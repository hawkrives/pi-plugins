// Tasks that start from a branch, against a real server, with real clones: one only git knows, and one of jj's alone.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { leftBy, TasksKind } from "../contract.ts";
import { branched, push, remoteBranches } from "./branches.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";

const manageOf = async (dir: string, thing: string, ctx: Ctx<PiRoamPrincipal>) => {
	const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
	const tasks = withTicks(found, "manage")!;
	await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
	return tasks;
};
type Manage = Awaited<ReturnType<typeof manageOf>>;

/** Runs `use` as the owner of a server with jj and tasks, its clones in a folder of its own. */
async function served(use: (dir: string, tasks: Manage, ctx: Ctx<PiRoamPrincipal>) => Promise<void>) {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-from-")));
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks"]) }, context);
	try {
		const ann = await owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		}, context);
		await (await t.client(ann, context)).root(async (ctx) => use(dir, await manageOf(dir, thing, ctx), ctx), context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
}

/** The clone's local bookmarks and what they are at. */
const bookmarks = (source: string) =>
	sh(source, "jj", "bookmark", "list", "-T", 'if(!remote, name ++ " " ++ normal_target.commit_id() ++ "\\n")');
const commitOf = (dir: string, revision: string) =>
	sh(dir, "jj", "log", "--no-graph", "-r", revision, "-T", "commit_id").trim();
const finish = async (tasks: Manage, ctx: Ctx<PiRoamPrincipal>, session: never) => {
	const left = await tasks.report({ session }, ctx);
	await tasks.finish({ session, accepted: leftBy(left) }, ctx);
	return left;
};
const states = (report: { repos: readonly { state: string }[] }) => report.repos.map(({ state }) => state);

for (const kind of ["git", "jj"] as const) {
	test(`carries a branch on and leaves the rest as it was (${kind} clone)`, { timeout: 180_000 }, async () =>
		served(async (dir, tasks, ctx) => {
			const source = branched(dir, "api", kind);
			const from = [{ source, branch: "feat", carryOn: true }];
			const remoteBefore = remoteBranches(dir, "api");
			// A clone only git knows becomes jj's by the first task; what it has then is what must stay.
			await tasks.branches({ source }, ctx);
			const before = bookmarks(source);

			const { session } = await tasks.create({ name: "Adopt", prompt: "", sources: [], from }, ctx);
			const checkout = join(dir, "tasks/adopt", kind === "git" ? "api" : "api-jj");
			assert.equal(readFileSync(join(checkout, "feat"), "utf8"), "feat\n");
			// The remote moved while the task was made would be here too: it starts at the newest, fetched then.
			assert.match(bookmarks(source), /^feat /m);
			assert.doesNotMatch(bookmarks(source), /^task\//m);
			await assert.rejects(
				tasks.create({ name: "Twice", prompt: "", sources: [], from }, ctx),
				/"Adopt" works on feat/,
			);

			sh(checkout, "jj", "describe", "-m", "more");
			sh(checkout, "jj", "new");
			sh(checkout, "jj", "bookmark", "set", "feat", "-r", "@-");
			// Not pushed yet: finishing must say so, though the branch is on the remote.
			assert.deepEqual(states(await tasks.report({ session }, ctx)), ["unpushed"]);
			sh(checkout, "jj", "git", "push", "-b", "feat");
			const pushed = remoteBranches(dir, "api");
			assert.notEqual(pushed, remoteBefore);

			assert.deepEqual(states(await finish(tasks, ctx, session as never)), ["clean"]);
			assert.equal(bookmarks(source), before, "the bookmark the task made is forgotten, the others stay");
			assert.equal(remoteBranches(dir, "api"), pushed, "nothing on the remote goes");
			const queued = spawnSync("jj", ["git", "push", "--deleted", "--dry-run"], { cwd: source, encoding: "utf8" });
			assert.doesNotMatch(queued.stderr, /delete/i, "and no deletion waits to be pushed");
		}),
	);

	test(`reviews a branch with no bookmark (${kind} clone)`, { timeout: 180_000 }, async () =>
		served(async (dir, tasks, ctx) => {
			const source = branched(dir, "api", kind);
			await tasks.branches({ source }, ctx);
			const before = bookmarks(source);
			const remoteBefore = remoteBranches(dir, "api");
			const from = [{ source, branch: "feat", carryOn: false }];
			const { session } = await tasks.create({ name: "Review", prompt: "", sources: [source], from }, ctx);
			const checkout = join(dir, "tasks/review", kind === "git" ? "api" : "api-jj");
			assert.equal(readFileSync(join(checkout, "feat"), "utf8"), "feat\n");
			assert.equal(bookmarks(source), before);
			assert.match(readFileSync(join(dir, "tasks/review/.pi-task.json"), "utf8"), /"bookmark": ""/);
			assert.deepEqual(states(await finish(tasks, ctx, session as never)), ["clean"]);
			assert.equal(bookmarks(source), before);
			assert.equal(remoteBranches(dir, "api"), remoteBefore);
		}),
	);
}

test("keeps a bookmark that was there, moving one that is only behind", { timeout: 180_000 }, async () =>
	served(async (dir, tasks, ctx) => {
		const source = branched(dir, "api", "git");
		await tasks.branches({ source }, ctx);
		// The person's own, made before the remote's branch moved on.
		sh(source, "jj", "bookmark", "track", "feat", "--remote", "origin");
		sh(source, "jj", "bookmark", "set", "feat", "-r", "feat@origin");
		sh(source, "jj", "bookmark", "untrack", "feat", "--remote", "origin");
		push(dir, "api", "feat", "later");
		const from = [{ source, branch: "feat", carryOn: true }];
		const { session } = await tasks.create({ name: "Behind", prompt: "", sources: [], from }, ctx);
		assert.ok(existsSync(join(dir, "tasks/behind/api/later")), "starts at the newest commit on the remote");
		await finish(tasks, ctx, session as never);
		assert.equal(commitOf(source, "bookmarks(exact:feat)"), commitOf(source, "feat@origin"));
	}),
);

test("refuses a branch that would be taken from under someone", { timeout: 180_000 }, async () =>
	served(async (dir, tasks, ctx) => {
		const source = branched(dir, "api", "git");
		const create = (branch: string, carryOn = true) =>
			tasks.create({ name: "No", prompt: "", sources: [], from: [{ source, branch, carryOn }] }, ctx);
		await assert.rejects(create("nope"), /no branch nope/);
		await assert.rejects(create("main"), /default branch/);
		await assert.rejects(create("a;b"), /won't put in a command/);

		sh(source, "git", "fetch", "-q", "origin");
		sh(source, "git", "switch", "-q", "feat");
		await assert.rejects(create("feat"), /has feat checked out/);
		assert.equal(sh(source, "git", "symbolic-ref", "HEAD").trim(), "refs/heads/feat");

		// A commit of the person's own on it.
		const who = ["-c", "user.name=T", "-c", "user.email=t@e.com"];
		sh(source, "git", ...who, "commit", "-q", "--allow-empty", "-m", "mine alone");
		sh(source, "git", "switch", "-q", "main");
		await tasks.branches({ source }, ctx);
		const before = bookmarks(source);
		await assert.rejects(create("feat"), /has commits that origin's doesn't/);
		assert.equal(bookmarks(source), before);
		assert.ok(!existsSync(join(dir, "tasks/no")));

		// Reviewing takes no bookmark, so none of this stands in its way.
		await create("feat", false);
		assert.equal(bookmarks(source), before);
	}),
);

test("a start that fails puts the clone's bookmarks back", { timeout: 180_000 }, async () =>
	served(async (dir, tasks, ctx) => {
		const source = branched(dir, "api", "git");
		const web = clone(dir, "web");
		await tasks.branches({ source }, ctx);
		const before = bookmarks(source);
		const from = [
			{ source, branch: "feat", carryOn: true },
			{ source: web, branch: "nope", carryOn: true },
		];
		await assert.rejects(tasks.create({ name: "Half", prompt: "", sources: [], from }, ctx), /no branch nope/);
		assert.equal(bookmarks(source), before);
		assert.doesNotMatch(sh(source, "jj", "workspace", "list"), /half/);
		assert.ok(!existsSync(join(dir, "tasks/half")));
	}),
);

test("lists the branches a remote has now, but the default one", { timeout: 180_000 }, async () =>
	served(async (dir, tasks, ctx) => {
		const source = branched(dir, "api", "git");
		const listed = async () =>
			(await tasks.branches({ source }, ctx)).map(({ remote, branch }) => `${remote}/${branch}`);
		assert.deepEqual(await listed(), ["origin/feat", "origin/other"]);
		push(dir, "api", "fresh", "fresh");
		assert.deepEqual(await listed(), ["origin/feat", "origin/fresh", "origin/other"]);
	}),
);
