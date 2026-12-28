// A Pi that had an older MR watch: what it stored is taken over.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { MrWatchKind } from "../contract.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone } from "./setup.ts";
import { OldKind } from "./v0.1.1/contract.ts";

const CURRENT = fileURLToPath(new URL("../", import.meta.url));
const OLD = fileURLToPath(new URL("./v0.1.1/", import.meta.url));

test("what 0.1.1 stored is read after the update", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-upgrade-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const [pkg] = await installed(dir, ["jj", "tasks", "mr-watch"]);
	/** Puts the code in `from` where the Pi loads MR watch from. */
	const install = async (from: string) => {
		await rm(join(pkg!, "mr-watch"), { recursive: true });
		await cp(from, join(pkg!, "mr-watch"), { recursive: true });
	};
	await install(OLD);
	let t = await testServer({ plugins: [pkg!, TEST_MODEL_PROVIDER] }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const seeded = (name: typeof TasksKind.name | typeof MrWatchKind.name) =>
		asServer(async (ctx) => {
			const thing = (await ctx.get(OneThing, { kind: name })).thing;
			return until(thing, (id) => id !== "", within(name, ctx));
		});
	/** `session`'s transcript, its agent on `model` when given. */
	const reading = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>, provider?: string) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		if (provider !== undefined) {
			const model = { provider: provider as never, model: ids.model("faux-1"), thinking: "off" } as const;
			await withTicks(agent, "configure")!.setModel({ model }, ctx);
		}
		const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
		return withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
	};
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		const ann = await owner(t, context);
		const tasksThing = await seeded(TasksKind.name);
		const watchThing = await seeded(MrWatchKind.name);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script: ["Noted."] }, context);
		forge.write([{ repo: "o/api", number: 1, branch: "ann/fix", head: "" }]);
		let session!: SessionId;

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never });
			const tasks = withTicks(found, "manage")!;
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			session = (await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx)).session;
			await reading(session, ctx, provider);

			// What 0.1.1 kept: a watch with a message not yet sent, and the page's row for it.
			const now = Date.now();
			const url = "https://github.com/o/api/pull/1";
			const repo = { name: "api", nextSearch: now, failures: 0, problem: "", landed: [] };
			const watch = {
				session,
				repo: "api",
				ref: { forge: "github", host: "github.com", project: "o/api", number: 1, url },
				state: { lifecycle: "open", approved: false, comments: [], openThreads: 0 },
				changedAt: now,
				lookedAt: now,
				nextAt: now,
				failures: 0,
				problem: "",
				pending: [],
				firstEventAt: 0,
				lastEventAt: 0,
				outbox: { id: "old", text: "Written by the old version.", retryAt: 0 },
				sent: 1,
				heldSince: 0,
			};
			const seen = { session, firstSeen: now, ready: false, judgeAt: 0, repos: [repo] };
			const row = { session, repo: "api", label: "o/api#1", url, lifecycle: "open", pipeline: "none" };
			const board = { rows: [{ ...row, conflict: false, held: false, problem: "" }], ready: [], problems: [] };
			const old = await ctx.get(OldKind.contract, { workspace: PI_WORKSPACE, thing: watchThing as never });
			await withTicks(old, "manage")!.check(
				{ memory: JSON.stringify({ tasks: [seen], watches: [watch] }), board: JSON.stringify(board) },
				ctx,
			);
		}, context);

		await install(CURRENT);
		t = await t.restart(context);
		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing: watchThing as never });
			const watch = withTicks(found, "manage")!;
			const read = await reading(session, ctx);
			await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes("Written by the old version."),
				within("the old message", ctx),
			);
			const rows = await until(watch.board, (board) => board.rows.length === 1, within("the old watch", ctx));
			assert.equal(rows.rows[0]!.label, "o/api#1");
			// And it can be written again: a new look finds what is new.
			const comment = { id: "n", author: "bea", body: "hi", at: new Date().toISOString() };
			forge.write([{ repo: "o/api", number: 1, branch: "ann/fix", head: "", comments: [comment] }]);
			await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes("MR o/api#1: 1 new comment."),
				within("news", ctx),
			);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
