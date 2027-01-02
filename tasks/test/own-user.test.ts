import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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
	type SessionId,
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
import { leftBy, type PushRepo, PushRequest, TasksKind } from "../contract.ts";
import { comesDown } from "../own-user.server.ts";
import { branched, remoteBranches } from "./branches.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { conversationOf } from "./sessions.ts";
import { codingTools, units } from "./units.ts";

test("what comes down to a session with its own user", () => {
	const plain = (kind: string) => comesDown(kind, kind);
	for (const kind of ["pi.tools.coding", "pi.terminals.tools", "pi.prompt.instructions", "natsume.tasks.tasks"])
		assert.ok(plain(kind), kind);
	for (const kind of [
		"pi.agent-to-agent.messages",
		"pi.mcp.server",
		"pi.control.plugins",
		"pi.ports.forwards",
		"natsume.mr-watch.watch",
		"somebody.else.tools",
	])
		assert.ok(!plain(kind), kind);
	assert.ok(!comesDown("pi.ssh.host", "pi.environments.machine"));
	assert.ok(comesDown("somebody.models.provider", "pi.providers.model-provider"));
});

const code = (lines: string) =>
	callAnswer("codemode", {
		code: `const t = async (f) => { try { return JSON.stringify(await f()); } catch (e) { return "REFUSED " + e.message; } };
const sh = async (command) => { const r = await tools.bash({ command }); return String(r.output ?? r); };
${lines}`,
	});

test("a task with a user of its own", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-own-")));
	const { folder: unitFiles, restore } = await units(dir);
	const t = await testServer({ plugins: [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER] }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
		const ann = await owner(t, context);
		const one = (kind: string) =>
			asServer(async (ctx) => {
				const found = (await ctx.get(OneThing, { kind: kind as never })).thing;
				return until(found, (id) => id !== "", within(kind, ctx));
			});
		await codingTools(t);
		const device = await one(ThisDevice.name);
		const thing = await one(TasksKind.name);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const pushes = `return ["push", await t(() => tools.natsume__tasks__tasks__push({ repos: ["api"], pulls: [{ repo: "api", title: "Change api", body: "Why." }] }))].join("=> ");`;
		const script = [
			code(`const out = {
	home: await sh("echo $HOME"),
	machines: (await tools.pi__things__workspace__things({ kind: "pi__environments__machine" })).map((m) => m.name),
	device: await t(() => tools.pi__sessions__session__configure({ location: { machine: "${device}", folder: "/" } })),
	a2a: await t(async () => tools.pi__agent_to_agent__messages__send({ session: "x", text: "x" })),
	mine: (await tools.natsume__tasks__tasks__mine({})).tasks[0].machine,
	remove: await t(async () => tools.pi__things__workspace__remove({ thing: (await tools.natsume__tasks__tasks__mine({})).tasks[0].machine })),
	workers: await t(() => tools.natsume__tasks__tasks__start_workers({ why: "x", workers: [{ name: "w", prompt: "x", sources: ["${web}"] }] })),
};
return ["look", JSON.stringify(out)].join("=> ");`),
			"Looked.",
			code(
				`await sh("cd api && echo two > f && jj commit -m 'change api' && jj bookmark set ann/fix -r @-");\n${pushes}`,
			),
			"Declined.",
			code(pushes),
			"Pushed.",
			code(
				`await sh("cd api && jj describe -r @- -m 'change api better'");\n${pushes.replace(/, pulls: .*\] \}/, " }")}`,
			),
			"Rewritten.",
			code(
				`return ["refreshed", await t(() => tools.natsume__tasks__tasks__refresh({})), await sh("cd api && git log --format=%s origin/main")].join("=> ");`,
			),
			"Done.",
		];
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			const root = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder: root, bookmark: "ann/{task}" }, ctx);
			assert.equal(await tasks.ownUsers({}, ctx), true);

			// What can't be made whole leaves no user behind.
			await assert.rejects(
				tasks.create({ name: "Broken", prompt: "", sources: [join(dir, "clones/none")], ownUser: true }, ctx),
			);
			assert.deepEqual(
				readdirSync(unitFiles).filter((name) => name.endsWith(".sock")),
				[],
			);

			const { session } = await tasks.create({ name: "Fix", prompt: "", sources: [api, web], ownUser: true }, ctx);
			const task = (await until(tasks.tasks, (now) => now.length === 1, within("the task", ctx)))[0]!;
			assert.ok(task.machine !== undefined);
			assert.ok(task.folder.startsWith(unitFiles), task.folder);
			assert.ok(!existsSync(join(root, "fix")));
			assert.doesNotMatch(sh(api, "jj", "workspace", "list"), /fix/, "the clone isn't shared");

			const conversation = await conversationOf(session, ctx, model);
			const feed = withTicks(conversation, "send")!;
			const view = withTicks(conversation, "read")!.view;
			const say = (text: string) => feed.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
			/** What the agent's last code answered, once it starts with `label`. */
			const heard = async (label: string, times = 1): Promise<string> => {
				const all = (now: unknown) =>
					JSON.stringify(now ?? "")
						.split(`${label}=> `)
						.slice(1);
				const now = await until(view, (each) => all(each).length >= times, within(label, ctx));
				return all(now).at(-1)!.replaceAll("\\", "");
			};

			await say("Look around.");
			const look = await heard("look");
			assert.match(look, /"home":"[^"]*\.home/);
			assert.match(look, /"machines":\["Fix's own user"\]/);
			assert.match(look, /"device":"REFUSED/);
			assert.match(look, /"a2a":"REFUSED[^"]*does not exist/);
			assert.match(look, /"remove":"REFUSED/);
			assert.match(look, /"workers":"REFUSED[^"]*can't have workers/);

			const origin = (...args: string[]) => sh(api, "git", "ls-remote", "origin", ...args).trim();
			await say("Push.");
			const first = await asked(ctx);
			const shown = first.input.repos[0]!;
			assert.deepEqual(
				[shown.name, shown.bookmark, shown.before, shown.replaced, shown.files, shown.workflows],
				["api", "ann/fix", "", [], ["A f"], false],
			);
			assert.match(shown.commits.join(), /change api$/);
			await answer(first.request, false, ctx);
			assert.match(await heard("push"), /REFUSED/);
			assert.equal(origin("refs/heads/ann/fix"), "", "a no pushes nothing");

			await say("Push now.");
			await answer((await asked(ctx)).request, true, ctx);
			assert.match(await heard("push", 2), /"pull":/);
			assert.ok(origin("refs/heads/ann/fix").startsWith(shown.commit));
			assert.match(readFileSync(join(unitFiles, "pulls"), "utf8"), /"--head","ann\/fix".*"--title","Change api"/);

			await say("Reword it.");
			const again = await asked(ctx);
			assert.equal(again.input.repos[0]!.before, shown.commit);
			assert.equal(again.input.repos[0]!.replaced.length, 1, "the person sees what a rewritten branch drops");
			await answer(again.request, true, ctx);
			await heard("push", 3);
			assert.ok(origin("refs/heads/ann/fix").startsWith(again.input.repos[0]!.commit));

			// The remote moves on: the task hears of it only through the clone.
			const elsewhere = join(dir, "elsewhere");
			sh(dir, "git", "clone", "-q", join(dir, "remotes/api.git"), elsewhere);
			sh(
				elsewhere,
				"git",
				"-c",
				"user.name=T",
				"-c",
				"user.email=t@e.com",
				"commit",
				"--allow-empty",
				"-m",
				"later",
			);
			sh(elsewhere, "git", "push", "origin", "main");
			await say("Refresh.");
			assert.match(await heard("refreshed"), /=> later/);

			// The person's Changes tab reads the checkout as the task's user.
			const vcs = await ctx.get(Vcs, { session: session as SessionId });
			const read = await vcs.stack({ at: { machine: task.machine as never, folder: task.folder } }, ctx);
			assert.ok(read.kind === "repository");
			assert.match(JSON.stringify(read.stack.revisions), /api: change api better/);

			// Finishing keeps the commits no remote has in the clone, and takes the user away.
			const inWeb = join(task.folder, "web");
			writeFileSync(join(inWeb, "kept"), "x");
			writeFileSync(join(inWeb, "note"), "y");
			const left = leftBy(await tasks.report({ session }, ctx));
			assert.ok(
				left.some((line) => line.startsWith("web:unpushed:")),
				left.join(),
			);
			assert.ok(!left.some((line) => line.startsWith("api:unpushed")), left.join());
			await assert.rejects(tasks.finish({ session, accepted: [] }, ctx), /web:unpushed/);
			await tasks.finish({ session, accepted: left }, ctx);
			await until(tasks.tasks, (now) => now.length === 0, within("no task", ctx));
			assert.match(sh(web, "jj", "file", "list", "-r", "ann/fix"), /kept\nnote/);
			for (let tries = 0; tries < 100 && existsSync(task.folder); tries++)
				await new Promise((wake) => setTimeout(wake, 50));
			assert.ok(!existsSync(task.folder));
			assert.match(readFileSync(join(unitFiles, "log"), "utf8"), /start pi-task-remove@/);
		}, context);
	} finally {
		await t.close(context);
		restore();
		await rm(dir, { recursive: true, force: true });
	}
});

async function answer(request: string, allow: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await (await ctx.get(Request, { request: request as never })).answer!({ answer: { allow } }, ctx);
}

/** The next push the person is asked about, with what they are shown. */
async function asked(ctx: Ctx<PiRoamPrincipal>) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) {
				const ref = await ctx.get(Request, { request: row.request });
				assert.equal(row.type, PushRequest.name);
				const { input } = await ref.read!({}, ctx);
				return { request: row.request, input: input as never as { repos: PushRepo[] } };
			}
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}

test("a task with its own user starts from branches", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-own-from-")));
	const { restore } = await units(dir);
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks"]) }, context);
	try {
		const api = branched(dir, "api", "git");
		const web = branched(dir, "web", "git");
		const ann = await owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		}, context);
		const remoteBefore = remoteBranches(dir, "api") + remoteBranches(dir, "web");
		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			const root = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder: root, bookmark: "ann/{task}" }, ctx);
			const from = [
				{ source: api, branch: "feat", carryOn: true },
				{ source: web, branch: "feat", carryOn: false },
			];
			const { session } = await tasks.create({ name: "Both", prompt: "", sources: [], from, ownUser: true }, ctx);
			const [task] = await until(tasks.tasks, (now) => now.length === 1, within("the task", ctx));
			for (const name of ["api", "web"]) {
				const checkout = join(task!.folder, name);
				assert.ok(existsSync(join(checkout, "feat")), name);
				writeFileSync(join(checkout, "more"), name);
				sh(checkout, "jj", "commit", "-m", `more ${name}`);
			}
			const carried = join(task!.folder, "api");
			sh(carried, "jj", "bookmark", "set", "feat", "-r", "@-");
			assert.equal(
				sh(join(task!.folder, "web"), "jj", "bookmark", "list", "-T", 'if(!remote, name ++ " ")').trim(),
				"",
				"a review has no bookmark",
			);

			const left = await tasks.report({ session }, ctx);
			assert.deepEqual(
				left.repos.map(({ state }) => state),
				["unpushed", "unpushed"],
			);
			await tasks.finish({ session, accepted: leftBy(left) }, ctx);
			// What wasn't pushed is in the person's clones: on the branch carried on, and beside it for a review.
			assert.match(sh(api, "jj", "log", "--no-graph", "-r", "feat", "-T", "description"), /more api/);
			assert.match(sh(web, "jj", "log", "--no-graph", "-r", "pi-task/both", "-T", "description"), /more web/);
			assert.equal(remoteBranches(dir, "api") + remoteBranches(dir, "web"), remoteBefore);
		}, context);
	} finally {
		await t.close(context);
		restore();
		await rm(dir, { recursive: true, force: true });
	}
});
