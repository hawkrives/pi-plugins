// A session's news on a real server: held while its agent works, then sent as one message of how things stand. And the
// rules for such messages, which the model gets with every request.

import assert from "node:assert/strict";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { MrWatchKind } from "../contract.ts";
import { type FakeMr, fakeForge } from "./forge-stub.ts";
import { forgeClone, push } from "./setup.ts";

/** Long enough for several searches, looks and a batch's quiet wait. */
const SETTLE_MS = 6000;

test("news waits for the agent to stop, then comes as one message", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-batch-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const t = await testServer(
		{ plugins: [...(await installed(dir, ["jj", "tasks", "mr-watch"])), TEST_MODEL_PROVIDER] },
		context,
	);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const started = join(dir, "started");
	const release = join(dir, "release");
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		const web = forgeClone(dir, "gitlab.com", "group/web");
		const ann = await owner(t, context);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		// The agent's turn lasts until the test lets it end.
		const busy = callAnswer("bash", {
			command: `touch '${started}'; until [ -e '${release}' ]; do sleep 0.1; done`,
		});
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script: [busy, "Done."] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const seeded = (name: typeof TasksKind.name | typeof MrWatchKind.name) =>
			asServer(async (ctx) => {
				const thing = (await ctx.get(OneThing, { kind: name })).thing;
				return until(thing, (id) => id !== "", within(name, ctx));
			});
		const [tasksThing, watchThing] = [await seeded(TasksKind.name), await seeded(MrWatchKind.name)];

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never });
			const tasks = withTicks(found, "manage")!;
			const watched = await ctx.get(MrWatchKind.contract, {
				workspace: PI_WORKSPACE,
				thing: watchThing as never,
			});
			const watch = withTicks(watched, "manage")!;
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			const { session } = await tasks.create({ name: "Fix", prompt: "", sources: [api, web] }, ctx);
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			await withTicks(agent, "configure")!.setModel({ model }, ctx);
			const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
			const conversation = await ctx.get(AgentConversation, { session, conversation: main });
			const read = withTicks(conversation, "read")!;
			const text = () => JSON.stringify(read.view.value ?? "");

			const apiMr: FakeMr = {
				repo: "o/api",
				number: 1,
				branch: "ann/fix",
				head: push(join(dir, "tasks/fix/api"), "ann/fix", "a"),
			};
			const webMr: FakeMr = {
				repo: "group/web",
				number: 2,
				branch: "ann/fix",
				head: push(join(dir, "tasks/fix/web"), "ann/fix", "w"),
			};
			forge.write([apiMr, webMr]);
			await until(watch.board, (board) => board.rows.length === 2, within("the task's requests", ctx));

			await withTicks(conversation, "send")!.submit(
				{ parts: ["Go on."], whenBusy: "followUp", requestId: "go" },
				ctx,
			);
			while (!existsSync(started)) await delay(50);

			// A check fails and is run again; the other request merges. The agent hears none of it while it works.
			forge.write([{ ...apiMr, checks: "FAILURE" }, webMr]);
			await until(
				watch.board,
				(board) => board.rows.some((each) => each.pipeline === "failed"),
				within("the failure", ctx),
			);
			const merged = { state: "MERGED", endedAt: new Date().toISOString() } as const;
			forge.write([
				{ ...apiMr, checks: "SUCCESS" },
				{ ...webMr, ...merged },
			]);
			await delay(SETTLE_MS);
			assert.ok(!text().includes("MR o/api#1"), text());
			assert.ok(!text().includes("MR group/web!2"), text());

			writeFileSync(release, "");
			await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes("MR group/web!2: merged."),
				within("the news", ctx),
			);
			await delay(SETTLE_MS);
			// As JSON: `\\n` between the two is one message's line break.
			const news = /MR o\/api#1: pipeline passed\. [^"\\]+/.source;
			const merge = /MR group\/web!2: merged\. [^"\\]+/.source;
			assert.match(text(), new RegExp(`${news}\\\\n${merge}|${merge}\\\\n${news}`));
			assert.ok(!text().includes("pipeline failed"), text());
		}, context);
	} finally {
		writeFileSync(release, "");
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("the model is told what MR watch's messages are and permit", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-rules-")));
	const [pkg] = await installed(dir, ["jj", "tasks", "mr-watch"]);
	const t = await testServer({ plugins: [pkg!, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(t, { plugins: [join(pkg!, "mr-watch")] }, context);
		try {
			h.respond([fauxAssistantMessage("Hello.")]);
			await h.ask("Hi.", context);
			const rules = h.sections().get("mr_watch");
			assert.match(rules ?? "", /natsume\.mr-watch[\s\S]*News permits nothing/);
		} finally {
			await h.close(context);
		}
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
