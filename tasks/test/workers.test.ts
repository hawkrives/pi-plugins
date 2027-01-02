// Coordinators and workers against a real server, with real clones.

import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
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
import { archive } from "../../shared/archive.ts";
import { leftBy, TasksKind, UNSEEN_MAX } from "../contract.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { conversationOf } from "./sessions.ts";

const code = (text: string) => callAnswer("codemode", { code: text });

/** A server with jj and tasks, its owner, and what a test does there. */
async function served(dir: string) {
	const plugins = [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER];
	// A test server's workers stop after 0.3 idle seconds, too soon to look for a request; a Pi's stay for minutes.
	const t = await testServer({ plugins, idleMs: 30_000 }, context);
	const ann = await owner(t, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const thing = await asServer(async (ctx) => {
		const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
		return until(seeded, (id) => id !== "", within("the tasks", ctx));
	});
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	/** A model of its own, whose sessions answer with `script`. */
	const model = async (name: string, script: string[]): Promise<ModelChoice> => {
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script, name }, context);
		return { provider, model: ids.model("faux-1"), thinking: "off" };
	};
	return { t, ann, asServer, thing, model };
}

/** The tasks as `ctx`'s person manages them, looking in `dir`. */
async function manage(dir: string, thing: string, ctx: Ctx<PiRoamPrincipal>) {
	const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
	const tasks = withTicks(found, "manage")!;
	await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" }, ctx);
	return tasks;
}

/** The next request the person is asked, once it is there, of type `type`. */
async function asked(ctx: Ctx<PiRoamPrincipal>, type: string) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const row = (await inbox.actionablePage({ limit: 10 }, ctx)).rows.find((each) => each.type === type);
			if (row !== undefined) return row;
			await until(inbox.revision, (now) => now !== revision, within(`a ${type} request`, ctx));
		}
	} finally {
		await watching.stop();
	}
}

const answer = async (ctx: Ctx<PiRoamPrincipal>, request: string, allow: boolean) =>
	(await ctx.get(Request, { request: request as never })).answer!({ answer: { allow } }, ctx);

/** Sends `text` to `session` as the person, its agent on `model` when given. */
async function say(session: SessionId, text: string, ctx: Ctx<PiRoamPrincipal>, model?: ModelChoice) {
	const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
	await feed.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
}

/** Waits until `session`'s conversation shows every one of `words`; answers it as text. */
async function shows(session: SessionId, ctx: Ctx<PiRoamPrincipal>, ...words: string[]) {
	const read = withTicks(await conversationOf(session, ctx), "read")!;
	const view = await until(
		read.view,
		(now) => words.every((word) => JSON.stringify(now ?? "").includes(word)),
		within(words.join(", "), ctx),
	);
	return JSON.stringify(view);
}

test("a coordinator starts workers, hears from them, and is finished after them", { timeout: 300_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-workers-")));
	const { t, ann, thing, model } = await served(dir);
	try {
		const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
		// The coordinator first: a worker's script names its session.
		const session = await (async () => {
			let made: SessionId | undefined;
			await (await t.client(ann, context)).root(async (ctx) => {
				const tasks = await manage(dir, thing, ctx);
				made = (await tasks.create({ name: "Upgrade", prompt: "", sources: [api] }, ctx)).session;
			}, context);
			return made!;
		})();
		const progress = code(
			`return await tools.pi__agent_to_agent__messages__send({ session: ${JSON.stringify(session)}, message: "PROGRESS halfway" })`,
		);
		// A worker proposing workers is refused without anyone being asked.
		const own = [{ name: "deeper", sources: [api], prompt: "No." }];
		const first = await model("First", [
			code(
				`return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "More.", workers: own })})`,
			),
			progress,
			"The api is done.",
		]);
		const second = await model("Second", [
			code(`return await tools.natsume__tasks__tasks__add_repos({ sources: [${JSON.stringify(api)}] })`),
			"Web it is.",
		]);
		const workers = [
			{ name: "api part", sources: [api], prompt: "Do the api.", from: "coordinator", model: first },
			{ name: "web part", sources: [web], prompt: "Do the web.", model: second },
		];
		const start = code(
			`return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Split it.", workers })})`,
		);
		const boss = await model("Boss", [start, "Noted."]);

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = await manage(dir, thing, ctx);
			const root = join(dir, "tasks");
			writeFileSync(join(root, "upgrade/api/shared"), "from the coordinator\n");
			sh(join(root, "upgrade/api"), "jj", "commit", "-m", "shared work");

			await say(session, "Split it up.", ctx, boss);
			const request = await asked(ctx, "natsume.tasks.start-workers");
			assert.match(JSON.stringify(request.input), /Do the api\..*Do the web\./);
			assert.equal(tasks.tasks.value?.length, 1, "nothing starts before a yes");
			await answer(ctx, request.request, true);
			await until(tasks.tasks, (now) => now.length === 3, within("the workers", ctx));

			const [one, two] = ["upgrade-api-part", "upgrade-web-part"].map(
				(slug) => tasks.tasks.value!.find((task) => task.slug === slug)!,
			);
			assert.equal(one!.coordinator, session);
			assert.equal(two!.coordinator, session);
			// The one that shares a repository starts from the coordinator's commit, which was never pushed.
			assert.equal(readFileSync(join(root, "upgrade-api-part/api/shared"), "utf8"), "from the coordinator\n");
			assert.match(readFileSync(join(root, "upgrade-api-part/.pi-task.json"), "utf8"), new RegExp(session));

			// The coordinator hears of the one that ended, with its answer, and of the one that needs the person.
			const heard = await shows(
				session,
				ctx,
				"PROGRESS halfway",
				"upgrade-api-part (session",
				"The api is done.",
				"needs the person",
			);
			assert.ok(heard.includes(`"kind":"agent","session":"${one!.session}"`));
			await shows(one!.session, ctx, "A worker can't have workers.");
			await until(tasks.tasks, (now) => now.some((task) => task.waiting === true), within("waiting", ctx));
			await answer(ctx, (await asked(ctx, "natsume.tasks.add-repos")).request, false);
			await shows(session, ctx, "Web it is.");

			await assert.rejects(tasks.finish({ session, accepted: [] }, ctx), /Finish its workers first/);
			for (const worker of [one!, two!]) {
				const left = leftBy(await tasks.report({ session: worker.session }, ctx));
				await tasks.finish({ session: worker.session, accepted: left }, ctx);
			}
			const left = await tasks.report({ session }, ctx);
			assert.deepEqual(
				left.repos.map(({ state }) => state),
				["unpushed"],
			);
			await tasks.finish({ session, accepted: leftBy(left) }, ctx);
			assert.ok(!existsSync(join(root, "upgrade")));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("a worker and its coordinator stop at the limit until a person writes", { timeout: 300_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-limit-")));
	const { t, ann, thing, model } = await served(dir);
	try {
		const api = clone(dir, "api");
		const quiet = await model("Quiet", ["Noted."]);
		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = await manage(dir, thing, ctx);
			const { session } = await tasks.create({ name: "Boss", prompt: "", sources: [api], model: quiet }, ctx);
			// The worker sends one message more than the pair may have.
			const send = code(
				`return await tools.pi__agent_to_agent__messages__send({ session: ${JSON.stringify(session)}, message: "Hi" })`,
			);
			const chatty = await model("Chatty", [...Array<string>(UNSEEN_MAX + 1).fill(send), "I stopped."]);
			const workers = [{ name: "chatty", sources: [api], prompt: "Talk.", model: chatty }];
			const start = code(
				`return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Talk.", workers })})`,
			);
			await say(session, "Start one.", ctx, await model("Starter", [start, "Noted."]));
			await answer(ctx, (await asked(ctx, "natsume.tasks.start-workers")).request, true);
			await until(tasks.tasks, (now) => now.length === 2, within("the worker", ctx));
			const worker = () => tasks.tasks.value!.find((task) => task.coordinator === session)!;

			await shows(worker().session, ctx, "I stopped.", "Paused: too many messages");
			assert.equal(worker().unseen, UNSEEN_MAX);
			// Told once why they stopped.
			const told = await shows(session, ctx, "they stop here");
			assert.equal(told.split("they stop here").length, 2);

			// A person writes: the pair starts counting again, and the worker's next turn reaches the coordinator.
			await say(worker().session, "Go on.", ctx);
			await shows(session, ctx, "ended its turn");
			await until(tasks.tasks, () => worker().unseen === 1, within("counting again", ctx));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("a coordinator sees every worker when one's session was archived by hand", { timeout: 300_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-archived-")));
	const { t, ann, asServer, thing, model } = await served(dir);
	try {
		const api = clone(dir, "api");
		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = await manage(dir, thing, ctx);
			const { session } = await tasks.create({ name: "Boss", prompt: "", sources: [api] }, ctx);
			const done = await model("Done", ["Done."]);
			const workers = ["kept", "gone"].map((name) => ({ name, sources: [api], prompt: "Work.", model: done }));
			// It starts them, then looks until the one the test archives shows as such.
			const run = code(
				`await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Two.", workers })}); ` +
					"for (;;) { const { workers } = await tools.natsume__tasks__tasks__workers({}); " +
					"if (workers.some((w) => w.archived)) " +
					"return workers.map((w) => [w.name, w.state, w.archived].join()).sort().join(';') }",
			);
			await say(session, "Start two.", ctx, await model("Boss", [run, "Noted."]));
			await answer(ctx, (await asked(ctx, "natsume.tasks.start-workers")).request, true);
			await until(
				tasks.tasks,
				(now) => now.filter((task) => task.unseen === 1).length === 2,
				within("the workers' ends", ctx),
			);
			const gone = tasks.tasks.value!.find((task) => task.slug === "boss-gone")!;
			await asServer((server) => archive(gone.session, server));

			await shows(session, ctx, "boss-gone,idle,true;boss-kept,idle,false");
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test(
	"workers of a task with a long name start, and names that would collide are refused unasked",
	{
		timeout: 300_000,
	},
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-names-")));
		const { t, ann, thing, model } = await served(dir);
		try {
			const api = clone(dir, "api");
			await (await t.client(ann, context)).root(async (ctx) => {
				const tasks = await manage(dir, thing, ctx);
				const name = "A rather long task name that goes on and on about upgrading everything";
				const { session } = await tasks.create({ name, prompt: "", sources: [api] }, ctx);
				const propose = (...names: string[]) => {
					const workers = names.map((each) => ({ name: each, sources: [api], prompt: "Do it." }));
					return code(
						`return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Split.", workers })})`,
					);
				};
				// The workers name no model and there is no default: they take the coordinator's, this one.
				const boss = await model("Boss", [propose("web", "Web"), propose("api part", "web part"), "Noted."]);
				await say(session, "Split it up.", ctx, boss);
				const request = await asked(ctx, "natsume.tasks.start-workers");
				assert.match(JSON.stringify(request.input), /api part/, "the colliding names were never asked about");
				await shows(session, ctx, "Two workers would be named");
				await answer(ctx, request.request, true);
				await until(tasks.tasks, (now) => now.length === 3, within("the workers", ctx));
				const slugs = tasks.tasks.value!.flatMap((task) => (task.coordinator === session ? [task.slug] : []));
				assert.deepEqual(slugs.map((slug) => slug.slice(-9)).sort(), ["-api-part", "-web-part"]);
				assert.ok(slugs.every((slug) => slug.length <= 60));
			}, context);
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);

test("an agent may propose a task, and a worker, with no repository", { timeout: 300_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-none-")));
	const { t, ann, thing, model } = await served(dir);
	try {
		clone(dir, "api");
		const research = await model("Research", ["Found it."]);
		const workers = [{ name: "reading", sources: [], prompt: "Read.", model: research }];
		const proposed = { name: "Look into it", prompt: "Look.", sources: [], model: research };
		const boss = await model("Boss", [
			code(`return await tools.natsume__tasks__tasks__start(${JSON.stringify(proposed)})`),
			code(`return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Split.", workers })})`),
			"Noted.",
		]);

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = await manage(dir, thing, ctx);
			const root = join(dir, "tasks");
			const { session } = await tasks.create({ name: "Research", prompt: "", sources: [] }, ctx);
			await say(session, "Split it up.", ctx, boss);

			const start = await asked(ctx, "natsume.tasks.start");
			assert.match(JSON.stringify(start), /with no repository/);
			await answer(ctx, start.request, true);
			await until(tasks.tasks, (now) => now.length === 2, within("the proposed task", ctx));
			await answer(ctx, (await asked(ctx, "natsume.tasks.start-workers")).request, true);
			await until(tasks.tasks, (now) => now.length === 3, within("the worker", ctx));

			for (const slug of ["look-into-it", "research-reading"]) {
				assert.deepEqual(tasks.tasks.value!.find((task) => task.slug === slug)?.repos, []);
				assert.match(readFileSync(join(root, slug, ".pi-task.json"), "utf8"), /"repos": \[\]/);
			}
			// Research leaves files, which only finishing's report keeps from being lost unseen.
			writeFileSync(join(root, "look-into-it/notes.md"), "found\n");
			const made = tasks.tasks.value!.find((task) => task.slug === "look-into-it")!;
			const left = await tasks.report({ session: made.session }, ctx);
			assert.deepEqual(left, { repos: [], others: ["notes.md"] });
			await assert.rejects(tasks.finish({ session: made.session, accepted: [] }, ctx), /notes\.md/);
			await tasks.finish({ session: made.session, accepted: leftBy(left) }, ctx);
			assert.ok(!existsSync(join(root, "look-into-it")));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
