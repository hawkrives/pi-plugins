// The agents' tools on a real server: a task's agent and another session's share a merge request.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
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
	type SessionId,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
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
import { type FakeMr, fakeForge } from "./forge-stub.ts";
import { forgeClone, plainSession, push } from "./setup.ts";

const SETTLE_MS = 5000;
const URL = "https://github.com/o/api/pull/1";
const ISSUE = "https://github.com/o/api/issues/5";

const tool = (name: string, args: object) =>
	callAnswer("codemode", { code: `return await tools.natsume__mr_watch__watch__${name}(${JSON.stringify(args)})` });

test("agents watch, mute, take over and read a merge request", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-tools-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const t = await testServer(
		{ plugins: [...(await installed(dir, ["jj", "tasks", "mr-watch"])), TEST_MODEL_PROVIDER] },
		context,
	);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		const ann = await owner(t, context);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		// Each session takes its script's answers in turn: a call of a tool is two, each message from MR watch one.
		const modelOf = async (script: readonly string[]) => {
			const provider = await testModelProvider(t, { workspace: pi, by: ann, script: [...script] }, context);
			return { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		};
		const ofTask = await modelOf([
			...[tool("mute", { url: URL, muted: true }), "1", tool("mute", { url: URL, muted: false }), "2"],
			"Noted.",
			...[tool("show", { url: URL }), "3", tool("list", {}), "4"],
		]);
		const ofReviewer = await modelOf([
			...[tool("watch", { url: URL }), "1", tool("watch", { url: URL, untilMerged: true }), "2"],
			...[tool("watch", { url: "https://unknown.example/o/r/pull/1" }), "3"],
			...[tool("watch", { url: URL, take: true }), "4"],
			"Noted.",
			...[tool("watch", { url: ISSUE }), "5"],
			"Noted.",
		]);
		const seeded = (name: typeof TasksKind.name | typeof MrWatchKind.name) =>
			asServer(async (ctx) => {
				const thing = (await ctx.get(OneThing, { kind: name })).thing;
				return until(thing, (id) => id !== "", within(name, ctx));
			});
		const [tasksThing, watchThing] = [await seeded(TasksKind.name), await seeded(MrWatchKind.name)];

		/** A session that has no task. */
		const other = await asServer((ctx) => plainSession(ctx, pi, ann.person, dir));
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
			const { session } = await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx);

			const talk = async (id: SessionId, model: ModelChoice) => {
				const things = await ctx.get(ThingsList, { workspace: id, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: id, thing: idOf(AgentKind, row!)! });
				await withTicks(agent, "configure")!.setModel({ model }, ctx);
				const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
				const conversation = await ctx.get(AgentConversation, { session: id, conversation: main });
				const read = withTicks(conversation, "read")!;
				const said = async (words: string) =>
					JSON.stringify(
						await until(read.view, (view) => JSON.stringify(view ?? "").includes(words), within(words, ctx)),
					);
				let asked = 0;
				/** Has the agent make the script's next call, and waits for the answer to hold `words`. */
				const call = async (words: string) => {
					const requestId = `${id}-${++asked}`;
					await withTicks(conversation, "send")!.submit(
						{ parts: ["Go on."], whenBusy: "followUp", requestId },
						ctx,
					);
					return said(words);
				};
				return { call, said, text: () => JSON.stringify(read.view.value ?? "") };
			};
			const task = await talk(session, ofTask);
			const reviewer = await talk(other, ofReviewer);

			const head = push(join(dir, "tasks/fix/api"), "ann/fix", "a");
			const pr: FakeMr = { repo: "o/api", number: 1, branch: "ann/fix", head };
			forge.write([pr]);
			await until(watch.board, (board) => board.rows.length === 1, within("the task's request", ctx));

			await reviewer.call("belongs to session");
			await reviewer.call("will hear when it merges or closes");

			const note = (id: string, body: string) => ({ id, author: "bea", body, at: new Date().toISOString() });
			const muted = note("n1", "while muted");
			await task.call("Muted o/api#1.");
			forge.write([{ ...pr, comments: [muted] }]);
			await delay(SETTLE_MS);
			await task.call("Unmuted o/api#1.");
			assert.ok(!task.text().includes("new comment"));
			const comments = [muted, note("n2", "after it")];
			forge.write([{ ...pr, comments }]);
			await task.said("MR o/api#1: 1 new comment.");

			await task.call("| after it");
			await task.call("owner: session");
			await reviewer.call("isn't signed in to unknown.example");

			await reviewer.call("It belonged to session");
			await delay(SETTLE_MS);
			assert.deepEqual(
				watch.board.value!.rows.map((row) => row.session),
				[other],
				"the search doesn't bring it back to the task",
			);

			const before = task.text().split("MR o/api#1:").length;
			forge.write([{ ...pr, comments, state: "MERGED", endedAt: new Date().toISOString() }]);
			await reviewer.said("MR o/api#1: merged.");
			assert.equal(task.text().split("MR o/api#1:").length, before);
			await until(watch.board, (board) => board.ready.includes(session), within("the task is ready", ctx));

			const issue: FakeMr = { repo: "o/api", number: 5, branch: "", head: "", issue: true };
			forge.write([issue]);
			await reviewer.call("will hear of new comments and linked PRs");
			forge.write([{ ...issue, state: "CLOSED" }]);
			await reviewer.said("Issue o/api#5: closed as completed, no longer watched.");
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
