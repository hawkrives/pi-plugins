// A task started from a pull request's link: looked up, refused where it can't be, and proposed by an agent.

import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { StartRequest, TasksKind } from "../contract.ts";
import { branched, push } from "./branches.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { fakeGh, fakeGlab, onGitHub } from "./request-forge.ts";
import { conversationOf } from "./sessions.ts";

const LINK = "https://github.com/o/api/pull/7";
const FORKED = "https://github.com/o/api/pull/8";

test("starts a task from a pull request", { timeout: 240_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-request-")));
	fakeGh(dir, [
		{ project: "o/api", number: 7, branch: "feat", author: "alice", title: "Add feat" },
		{ project: "o/api", number: 8, branch: "theirs", author: "bob", title: "From a fork", head: "bob/api" },
	]);
	const t = await testServer(
		{ plugins: [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER], idleMs: 30_000 },
		context,
	);
	try {
		const api = branched(dir, "api", "git");
		onGitHub(dir, api, "origin", "o/api", "api");
		// A clone of something else is no clone of the request's project.
		clone(dir, "web");
		const ann = await owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		}, context);
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const proposed = { name: "Review it", prompt: "Review.", sources: [], from: [{ url: LINK, carryOn: false }] };
		const script = [
			callAnswer("codemode", {
				code: `return await tools.natsume__tasks__tasks__start(${JSON.stringify(proposed)})`,
			}),
			"Started.",
		];
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);

		await (await t.client(ann, context)).root(async (ctx: Ctx<PiRoamPrincipal>) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			const root = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder: root, bookmark: "ann/{task}" }, ctx);

			const request = await tasks.lookUp({ url: LINK }, ctx);
			assert.deepEqual(
				[request.label, request.title, request.author, request.me, request.state, request.branch],
				["o/api#7", "Add feat", "alice", "me", "open", "feat"],
			);
			assert.deepEqual(request.clones, [{ source: api, remote: "origin" }]);
			// A branch on a fork the clone has no remote for.
			assert.deepEqual((await tasks.lookUp({ url: FORKED }, ctx)).clones, [{ source: api, remote: "" }]);
			await assert.rejects(tasks.lookUp({ url: "https://github.com/o/gone/pull/1" }, ctx), /404/);

			const { session } = await tasks.create({ name: "Asks", prompt: "", sources: [] }, ctx);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
			await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);

			const inbox = await ctx.get(RequestInbox, {});
			const watching = await inbox.revision.watch(ctx);
			const [row] = await (async () => {
				for (;;) {
					const revision = inbox.revision.value;
					const { rows } = await inbox.actionablePage({ limit: 5 }, ctx);
					if (rows.length > 0) return rows;
					await until(inbox.revision, (now) => now !== revision, within("the request", ctx));
				}
			})();
			await watching.stop();
			const asked = await ctx.get(Request, { request: row!.request });
			assert.equal(row!.type, StartRequest.name);
			// The person is shown which branch of which request, and that it only reviews.
			assert.match(JSON.stringify(row), /reviewing the branch feat/);
			const { input } = await asked.read!({}, ctx);
			assert.deepEqual((input as { from: unknown }).from, [
				{
					source: api,
					branch: "feat",
					remote: "origin",
					carryOn: false,
					url: LINK,
					title: "Add feat",
					author: "alice",
				},
			]);

			// The branch moves on before the yes: the task starts at what it is then.
			push(dir, "api", "feat", "newer");
			await asked.answer!({ answer: { allow: true } }, ctx);
			await until(tasks.tasks, (now) => now.length === 2, within("the task", ctx));
			assert.ok(existsSync(join(root, "review-it/api/newer")));
			assert.match(readFileSync(join(root, "review-it/.pi-task.json"), "utf8"), /pull\/7/);
			assert.doesNotMatch(sh(api, "jj", "bookmark", "list"), /^feat/m);

			// Its prompt holds the words of the one who proposed it, never the request's.
			const heard = await until(
				withTicks(
					await conversationOf(tasks.tasks.value!.find((task) => task.slug === "review-it")!.session, ctx),
					"read",
				)!.view,
				(view) => JSON.stringify(view ?? "").includes("Review."),
				within("the prompt", ctx),
			);
			assert.doesNotMatch(JSON.stringify(heard), /Add feat/);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("finds a merge request's fork among the clone's remotes", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-merge-")));
	fakeGlab(dir);
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks"]) }, context);
	try {
		// The person's clone has their fork as `origin`, and the project as another remote.
		const web = clone(dir, "web");
		clone(dir, "upstream");
		sh(web, "git", "remote", "add", "upstream", "git@gitlab.com:group/web.git");
		sh(web, "git", "remote", "set-url", "origin", "git@gitlab.com:me/web.git");
		const ann = await owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		}, context);
		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "t/{task}" }, ctx);
			const request = await tasks.lookUp({ url: "https://gitlab.com/group/web/-/merge_requests/3" }, ctx);
			assert.deepEqual(request, {
				url: "https://gitlab.com/group/web/-/merge_requests/3",
				label: "group/web!3",
				title: "From a fork",
				author: "me",
				me: "me",
				state: "merged",
				branch: "fix",
				head: "me/web",
				clones: [{ source: web, remote: "origin" }],
			});
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
