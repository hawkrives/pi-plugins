import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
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
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { leftBy, TasksKind } from "../contract.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { conversationOf } from "./sessions.ts";

test("a task across repositories, from start to finish", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-")));
	const t = await testServer({ plugins: [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER] }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const [api, web, docs] = ["api", "web", "docs"].map((name) => clone(dir, name)) as [string, string, string];
		const ann = await owner(t, context);
		const thing = await asServer(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		});
		const machine = await asServer(async (ctx) => {
			const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing;
			return until(device, (id) => id !== "", within("this device", ctx));
		});
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const finish = callAnswer("codemode", { code: "return await tools.natsume__tasks__tasks__finish({})" });
		// The model the agent names for the task it proposes. Each session reads its model's script from the start.
		const script3 = ["On the chosen model.", finish, "Goodbye.", "Noted.", finish, "Goodbye again."];
		const third = await testModelProvider(t, { workspace: pi, by: ann, script: script3, name: "Third" }, context);
		const chosen = { provider: third, model: ids.model("faux-thinking"), thinking: "high" };
		const propose = (name: string) => {
			const input = { name, prompt: "Tidy the docs.", sources: [docs], model: chosen };
			return callAnswer("codemode", {
				code: `return await tools.natsume__tasks__tasks__start(${JSON.stringify(input)})`,
			});
		};
		const script = [
			callAnswer("codemode", {
				code: `return await tools.natsume__tasks__tasks__add_repos({ sources: [${JSON.stringify(docs)}] })`,
			}),
			"Added.",
			propose("Tidy docs"),
			"Not now, then.",
			propose("Tidy docs"),
			"Started.",
		];
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			const root = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder: root, bookmark: "ann/{task}" }, ctx);
			// Neither a second checkout nor a clone inside another is offered.
			sh(web, "git", "worktree", "add", join(dir, "clones/web-second"));
			mkdirSync(join(api, "vendored"));
			sh(join(api, "vendored"), "git", "init");
			assert.deepEqual(
				(await tasks.repos({}, ctx)).map(({ path }) => path),
				[api, docs, web],
			);

			// A task that can't be made whole leaves nothing.
			const lone = join(dir, "clones", "lone");
			mkdirSync(lone);
			sh(lone, "git", "init");
			await assert.rejects(tasks.create({ name: "Broken", prompt: "", sources: [api, lone] }, ctx), /no remote/);
			assert.ok(!existsSync(join(root, "broken")));
			assert.doesNotMatch(sh(api, "jj", "workspace", "list"), /broken/);
			assert.doesNotMatch(sh(api, "jj", "bookmark", "list", "--all"), /ann\/broken/);

			// A model Pi doesn't offer makes no task either.
			const unknown = { provider: third, model: ids.model("faux-none"), thinking: "off" } as const;
			const bad = { name: "Unknown model", prompt: "", sources: [api], model: unknown };
			await assert.rejects(tasks.create(bad, ctx), /model/i);
			assert.ok(!existsSync(join(root, "unknown-model")));
			assert.doesNotMatch(sh(api, "jj", "workspace", "list"), /unknown-model/);

			const { session } = await tasks.create({ name: "Fix Login", prompt: "", sources: [api, web] }, ctx);
			const folder = join(root, "fix-login");
			assert.ok(existsSync(join(folder, "api/AGENTS.md")));
			// git and gh work in a checkout.
			assert.equal(sh(join(folder, "api"), "git", "rev-parse", "--show-toplevel").trim(), join(folder, "api"));

			// Both repositories in one review, through the Changes tab's own object.
			writeFileSync(join(folder, "api/f"), "api\n");
			sh(join(folder, "api"), "jj", "commit", "-m", "change api");
			writeFileSync(join(folder, "web/AGENTS.md"), "Rules of web.\nMore.\n");
			const vcs = await ctx.get(Vcs, { session });
			const at = { machine: machine as never, folder };
			const read = await vcs.stack({ at }, ctx);
			assert.ok(read.kind === "repository");
			assert.deepEqual(
				read.stack.revisions.map(({ kind, title }) => [kind, title]),
				[
					["working", ""],
					["commit", "api: change api"],
				],
			);
			const range = { from: read.stack.revisions[1]!.revision, to: read.stack.revisions[0]!.revision };
			assert.deepEqual(
				(await vcs.files({ at, range }, ctx)).files.map(({ path }) => path),
				["api/f", "web/AGENTS.md"],
			);
			const patch = await vcs.patch({ at, range, path: "web/AGENTS.md" }, ctx);
			assert.match(patch.text, /\+More\./);
			const { comment } = await vcs.comment(
				{ at, anchor: { path: "web/AGENTS.md", side: "new", line: 2, endLine: 2 }, body: "Why?" },
				ctx,
			);
			const said = (await vcs.list({}, ctx)).find((each) => each.comment === comment);
			assert.deepEqual([said?.anchor.root, said?.anchor.quote], [folder, ["More."]]);

			// The agent asks for a third repository, and gets it once a person says yes.
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
			await feed.submit({ parts: ["Add the docs."], whenBusy: "steer", requestId: "one" }, ctx);
			const request = await asked(ctx);
			assert.ok(!existsSync(join(folder, "docs")), "nothing is added before the answer");
			await (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx);
			await until(tasks.tasks, ([task]) => task?.repos.length === 3, within("the third repository", ctx));
			assert.ok(existsSync(join(folder, "docs/AGENTS.md")));

			// It proposes a task: nothing on a no, and on a yes a session that gets the prompt as an agent's.
			await feed.submit({ parts: ["Tidy the docs apart."], whenBusy: "followUp", requestId: "two" }, ctx);
			await (await ctx.get(Request, { request: await asked(ctx) })).answer!({ answer: { allow: false } }, ctx);
			await feed.submit({ parts: ["Do, please."], whenBusy: "followUp", requestId: "three" }, ctx);
			const proposed = await asked(ctx);
			assert.ok(!existsSync(join(root, "tidy-docs")), "nothing starts before a yes");
			await (await ctx.get(Request, { request: proposed })).answer!({ answer: { allow: true } }, ctx);
			await until(tasks.tasks, (now) => now.length === 2, within("the proposed task", ctx));
			const other = tasks.tasks.value!.find((task) => task.slug === "tidy-docs")!;
			assert.ok(existsSync(join(root, "tidy-docs/docs/AGENTS.md")));
			const read2 = withTicks(await conversationOf(other.session, ctx), "read")!;
			const said2 = await until(
				read2.view,
				(view) => JSON.stringify(view ?? "").includes("Tidy the docs."),
				within("the prompt", ctx),
			);
			await until(
				read2.view,
				(view) => JSON.stringify(view ?? "").includes("On the chosen model."),
				within("the chosen model's answer", ctx),
			);
			const words = JSON.stringify(said2);
			assert.match(words, /A person read this prompt/);
			assert.ok(words.includes(`"kind":"agent","session":"${session}"`), "sent as the agent that wrote it");

			// Its agent asks to finish. A yes covers what the person was shown, not what turned up since.
			const ask = async () => {
				const one = await conversationOf(other.session, ctx);
				await withTicks(one, "send")!.submit(
					{ parts: ["Finish."], whenBusy: "followUp", requestId: uuidv7() },
					ctx,
				);
				return asked(ctx);
			};
			const left1 = await ask();
			writeFileSync(join(root, "tidy-docs/late.txt"), "x");
			await (await ctx.get(Request, { request: left1 })).answer!({ answer: { allow: true } }, ctx);
			await until(
				read2.view,
				(view) => JSON.stringify(view ?? "").includes("couldn't be finished"),
				within("the refusal", ctx),
			);
			assert.ok(existsSync(join(root, "tidy-docs/docs")));
			const left3 = await ask();
			await (await ctx.get(Request, { request: left3 })).answer!({ answer: { allow: true } }, ctx);
			await until(tasks.tasks, (now) => now.length === 1, within("the finished task", ctx));
			assert.ok(!existsSync(join(root, "tidy-docs")));

			// Finishing says what isn't pushed, and refuses to leave it.
			const report = await tasks.report({ session }, ctx);
			assert.deepEqual(
				report.repos.map(({ name, state }) => [name, state]),
				[
					["api", "unpushed"],
					["web", "unpushed"],
					["docs", "clean"],
				],
			);
			const shownOf = (name: string) => leftBy(report).filter((each) => each.startsWith(`${name}:`));
			await assert.rejects(tasks.finish({ session, accepted: shownOf("api") }, ctx), /web:unpushed/);
			assert.ok(existsSync(join(folder, "web/AGENTS.md")));
			writeFileSync(join(folder, "notes.txt"), "x");
			assert.ok(leftBy(await tasks.report({ session }, ctx)).includes("/notes.txt"));

			// Pushed, there is nothing left to lose; accepted, what isn't stays in the clone.
			const inApi = (...args: string[]) => sh(join(folder, "api"), "jj", ...args);
			inApi("bookmark", "set", "ann/fix-login", "-r", "@-");
			inApi("git", "push", "--bookmark", "ann/fix-login");
			const left = leftBy(await tasks.report({ session }, ctx));
			assert.deepEqual(
				left.map((each) => each.replace(/:unpushed:.*/, ":unpushed")),
				["web:unpushed", "/notes.txt"],
			);
			// A yes covers what was shown: a file ignored since then refuses, and the next list has it.
			writeFileSync(join(folder, "web/.git-ignored-later"), "x");
			writeFileSync(join(web, ".git/info/exclude"), ".git-ignored-later\n", { flag: "a" });
			await assert.rejects(tasks.finish({ session, accepted: left }, ctx), /web:ignored:\.git-ignored-later/);
			rmSync(join(folder, "web/.git-ignored-later"));
			await tasks.finish({ session, accepted: left }, ctx);
			assert.ok(!existsSync(folder));
			await until(tasks.tasks, (now) => now.length === 0, within("no task", ctx));
			for (const source of [api, web, docs]) {
				assert.doesNotMatch(sh(source, "jj", "workspace", "list"), /fix-login/);
				assert.doesNotMatch(sh(source, "git", "worktree", "list"), /fix-login/);
			}
			assert.match(sh(web, "jj", "diff", "-r", "bookmarks('ann/fix-login')"), /More\./, "web's work is kept");
			assert.match(sh(api, "jj", "bookmark", "list"), /ann\/fix-login/, "a bookmark not merged is kept");
			assert.doesNotMatch(sh(docs, "jj", "bookmark", "list"), /ann\/fix-login/, "one without work goes");
			const [row] = await asServer(async (server) =>
				(await server.get(Things, {})).archivedOf({ workspaces: [session] }, server),
			);
			assert.equal(row?.archived, true);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

/** The next request the person is asked, once it is there. */
async function asked(ctx: Ctx<PiRoamPrincipal>) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) return row.request;
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}
