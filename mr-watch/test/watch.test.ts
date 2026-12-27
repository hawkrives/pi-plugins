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
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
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
import { leftBy, TasksKind } from "../../tasks/contract.ts";
import { sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { MrWatchKind } from "../contract.ts";
import { type FakeMr, fakeForge } from "./forge-stub.ts";
import { forgeClone, push } from "./setup.ts";

type Tasks = WithTicks<typeof TasksKind.contract, ["manage"]>;
type Watch = WithTicks<typeof MrWatchKind.contract, ["manage"]>;

const SCALE = 0.02;
/** Long enough for several searches, looks and a batch's quiet wait. */
const SETTLE_MS = 6000;

/** The commits a local bookmark of `clone` points at; none when there is no such bookmark. */
const local = (clone: string, bookmark: string) =>
	sh(clone, "jj", "log", "--no-graph", "-r", `bookmarks(exact:"${bookmark}")`, "-T", "commit_id");
const now = () => new Date().toISOString();
const times = (text: string, words: string) => text.split(words).length - 1;

test("a task's merge requests, from failing to finished", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = String(SCALE);
	let t = await testServer(
		{ plugins: [...(await installed(dir, ["jj", "tasks", "mr-watch"])), TEST_MODEL_PROVIDER] },
		context,
	);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const seeded = (name: KindName) =>
		asServer(async (ctx) => {
			const thing = (await ctx.get(OneThing, { kind: name })).thing;
			return until(thing, (id) => id !== "", within(name, ctx));
		});
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		const web = forgeClone(dir, "gitlab.com", "group/web");
		const ann = await owner(t, context);
		const tasksThing = await seeded(TasksKind.name);
		const watchThing = await seeded(MrWatchKind.name);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script: ["Noted."] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const folder = join(dir, "tasks", "fix");
		const bookmark = "ann/fix";

		/** What a signed-in owner's page holds. */
		const asOwner = async (run: (ctx: Ctx<PiRoamPrincipal>, tasks: Tasks, watch: Watch) => Promise<void>) =>
			(await t.client(ann, context)).root(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, {
					workspace: PI_WORKSPACE,
					thing: tasksThing as never,
				});
				const watch = await ctx.get(MrWatchKind.contract, {
					workspace: PI_WORKSPACE,
					thing: watchThing as never,
				});
				await run(ctx, withTicks(found, "manage")!, withTicks(watch, "manage")!);
			}, context);

		let session!: SessionId;
		let apiHead = "";
		let webHead = "";
		const failing = "MR o/api#1: pipeline failed.";
		const both = "MR group/web!2: conflict with the target branch, 1 new comment.";
		const note = { id: "n1", author: "bea", body: "secret words", at: now() };
		const apiMr = (): FakeMr => ({ repo: "o/api", number: 1, branch: bookmark, head: apiHead, checks: "FAILURE" });
		const webMr = (): FakeMr => ({
			repo: "group/web",
			number: 2,
			branch: bookmark,
			head: webHead,
			conflict: true,
			comments: [note],
		});

		await asOwner(async (ctx, tasks) => {
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			session = (await tasks.create({ name: "Fix", prompt: "", sources: [api, web] }, ctx)).session;
			const read = await readingOf(session, ctx, model);
			const said = (words: string) =>
				until(read.view, (view) => JSON.stringify(view ?? "").includes(words), within(words, ctx));

			apiHead = push(join(folder, "api"), bookmark, "a");
			webHead = push(join(folder, "web"), bookmark, "w");
			forge.write([apiMr(), webMr()]);
			await said(failing);
			const text = JSON.stringify(await said(both));
			assert.ok(text.includes("MR watch"), "the message is the plugin's");
			assert.ok(!text.includes("secret words"), "no comment is quoted");
		});

		// Nothing is sent again after a restart; only what is new.
		t = await t.restart(context);
		await asOwner(async (ctx) => {
			const read = await readingOf(session, ctx, model);
			await delay(SETTLE_MS);
			const second = { id: "n2", author: "cal", body: "more", at: now() };
			forge.write([apiMr(), { ...webMr(), comments: [note, second] }]);
			const view = await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes("MR group/web!2: 1 new comment."),
				within("the new comment", ctx),
			);
			assert.equal(times(JSON.stringify(view), failing), times(JSON.stringify(view), "MR o/api#1:"));
		});

		// An archived session's news waits for it to be restored.
		await asOwner(async (ctx, _tasks, watch) => {
			const { parent } = (await ctx.get(Workspace, { workspace: session })).info.value;
			const above = withTicks(await ctx.get(Workspace, { workspace: parent! }), "move")!;
			await above.archiveWorkspace({ workspace: session, archived: true }, ctx);
			const third = { id: "n3", author: "dee", body: "still?", at: now() };
			forge.write([apiMr(), { ...webMr(), comments: [note, third] }]);
			const held = await until(watch.board, (board) => board.rows.some((row) => row.held), within("held news", ctx));
			// The page still names it.
			const row = held.rows.find((each) => each.held)!;
			assert.equal(row.archived, true);
			assert.equal(row.name, "Fix");
			await above.archiveWorkspace({ workspace: session, archived: false }, ctx);
			const read = await readingOf(session, ctx, model);
			await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes('from \\"dee\\"'),
				within("restored", ctx),
			);
		});

		await asOwner(async (ctx, tasks, watch) => {
			const read = await readingOf(session, ctx, model);
			const merged = { state: "MERGED", endedAt: now() } as const;
			// Both squashed: neither default branch gets the commits. The forge deletes one branch and keeps one.
			sh(join(dir, "remotes", "api.git"), "git", "update-ref", "-d", `refs/heads/${bookmark}`);

			// One merged and one still open is not ready.
			forge.write([{ ...apiMr(), ...merged }, webMr()]);
			await until(
				read.view,
				(view) => JSON.stringify(view ?? "").includes("o/api#1: merged."),
				within("merged", ctx),
			);
			await delay(SETTLE_MS);
			assert.deepEqual(watch.board.value?.ready, []);

			forge.write([
				{ ...apiMr(), ...merged },
				{ ...webMr(), ...merged },
			]);
			await until(watch.board, (board) => board.ready.includes(session), within("ready to finish", ctx));
			assert.deepEqual(watch.board.value!.rows.map(({ label, lifecycle }) => [label, lifecycle]).sort(), [
				["group/web!2", "merged"],
				["o/api#1", "merged"],
			]);

			const report = await tasks.report({ session }, ctx);
			assert.deepEqual(
				report.repos.map(({ state }) => state),
				["clean", "clean"],
			);
			await tasks.finish({ session, accepted: [] }, ctx);
			assert.ok(!existsSync(folder));
			assert.equal(local(api, bookmark), "");
			assert.equal(local(web, bookmark), "");
			await until(watch.board, (board) => board.rows.length === 0, within("the finished task forgotten", ctx));
		});

		// Work beyond what merged: neither ready nor without its bookmark.
		await asOwner(async (ctx, tasks, watch) => {
			const next = (await tasks.create({ name: "More", prompt: "", sources: [web] }, ctx)).session;
			await readingOf(next, ctx, model);
			const own = join(dir, "tasks", "more", "web");
			const head = push(own, "ann/more", "one");
			writeFileSync(join(own, "two"), "two\n");
			sh(own, "jj", "commit", "-m", "after the merge");
			sh(own, "jj", "bookmark", "set", "ann/more", "-r", "@-");
			forge.write([{ repo: "group/web", number: 3, branch: "ann/more", head, state: "MERGED", endedAt: now() }]);
			await until(watch.board, (board) => board.rows.some((row) => row.label === "group/web!3"), within("!3", ctx));
			await delay(SETTLE_MS);
			assert.deepEqual(watch.board.value?.ready, []);
			const report = await tasks.report({ session: next }, ctx);
			assert.deepEqual(
				report.repos.map(({ state }) => state),
				["unpushed"],
			);
			await tasks.finish({ session: next, accepted: leftBy(report) }, ctx);
			assert.notEqual(local(web, "ann/more"), "");
		});
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

/** `session`'s main conversation as the person reads it, its agent on `model`. */
async function readingOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>, model: ModelChoice) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	await withTicks(agent, "configure")!.setModel({ model }, ctx);
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	const conversation = await ctx.get(AgentConversation, { session, conversation: main });
	return withTicks(conversation, "read")!;
}
