import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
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
	until,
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
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { DropRequest, EditRequest, IdeasKind } from "../contract.ts";
import { asked } from "./asked.ts";

/** A script that reads the idea titled `title`, edits it with `change`, and answers what came of it. */
const edit = (title: string, change: object) =>
	callAnswer("codemode", {
		code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
			const { idea } = ideas.find((each) => each.title === ${JSON.stringify(title)});
			const now = await tools.natsume__ideas__ideas__get({ idea });
			try {
				await tools.natsume__ideas__ideas__edit({ idea, revision: now.revision, ...${JSON.stringify(change)} });
				return "asks " + now.asks + ": done";
			} catch (error) {
				return "asks " + now.asks + ": " + String(error.message ?? error);
			}`,
	});

test("an agent edits its own ideas, and others once a person allows it", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-edit-")));
	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas"])), TEST_MODEL_PROVIDER];
	const t = await testServer({ plugins }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const ann = await owner(t, context);
		const thingOf = (kind: typeof IdeasKind | typeof TasksKind) =>
			asServer(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: kind.name })).thing;
				return until(seeded, (id) => id !== "", within("the thing", ctx));
			});
		const [tasksThing, ideasThing] = [await thingOf(TasksKind), await thingOf(IdeasKind)];
		const record = { title: "Own", prompt: "Do it.", repos: [] };
		const script = [
			callAnswer("codemode", {
				code: `return await tools.natsume__ideas__ideas__record(${JSON.stringify(record)})`,
			}),
			"Step 0.",
			edit("Own", { prompt: "Do it twice." }),
			"Step 1.",
			edit("Theirs", { title: "Renamed", prompt: "Mine now." }),
			"Step 2.",
			edit("Theirs", { title: "Renamed", prompt: "Mine now." }),
			"Step 3.",
			edit("Own", { prompt: "Do it thrice." }),
			"Step 4.",
			edit("Own", { title: "Gone" }),
			"Step 5.",
		];
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const ideas = withTicks(
				await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
				"manage",
			)!;
			await tasks.configure({ roots: [dir], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
			await ideas.add({ title: "Theirs", text: "The person's words.", sources: [] }, ctx);
			const gone = await ideas.add({ title: "Gone", text: "x", sources: [] }, ctx);
			await ideas.drop({ idea: gone.idea }, ctx);
			const named = async (title: string) =>
				(await until(ideas.open, (rows) => rows.some((row) => row.title === title), within(title, ctx))).find(
					(row) => row.title === title,
				)!;

			const { session } = await tasks.create({ name: "Edits", prompt: "", sources: [] }, ctx);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
			const transcript = withTicks(await conversationOf(session, ctx), "read")!;
			let turn = 0;
			const send = () => feed.submit({ parts: ["Go."], whenBusy: "followUp", requestId: `turn-${turn++}` }, ctx);
			/** The transcript once the agent has said `Step n.` */
			const done = async (n: number) =>
				JSON.stringify(
					await until(
						transcript.view,
						(now) => JSON.stringify(now ?? "").includes(`"Step ${n}."`),
						within(`step ${n}`, ctx),
					),
				);

			await send();
			await done(0);
			// Its own idea: nobody is asked.
			await send();
			assert.match(await done(1), /asks false: done/);
			assert.equal((await named("Own")).text, "Do it twice.");

			// A person's: declined, then allowed, and nothing changes before the answer.
			const answer = async (allow: boolean) => {
				const request = await asked(ctx);
				const theirs = await named("Theirs");
				assert.equal(theirs.text, "The person's words.");
				const row = await (await ctx.get(Request, { request })).read!({}, ctx);
				assert.equal(row.type, EditRequest.name);
				assert.deepEqual(row.input, {
					idea: theirs.idea,
					revision: 1,
					before: { title: "Theirs", text: "The person's words.", sources: [] },
					after: { title: "Renamed", text: "Mine now.", sources: [] },
				});
				await (await ctx.get(Request, { request })).answer!({ answer: { allow } }, ctx);
			};
			await send();
			await answer(false);
			assert.match(await done(2), /asks true: [^"]*declined/);
			await send();
			await answer(true);
			assert.match(await done(3), /asks true: done/);
			assert.equal((await named("Renamed")).text, "Mine now.");

			// Its own, once a person has edited it, is asked about too; and a stale yes changes nothing.
			const own = await named("Own");
			await ideas.edit({ idea: own.idea, revision: 2, title: "Own", text: "Person's fix.", sources: [] }, ctx);
			await send();
			const request = await asked(ctx);
			await ideas.edit({ idea: own.idea, revision: 3, title: "Own", text: "Newer.", sources: [] }, ctx);
			await (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx);
			assert.match(await done(4), /asks true: [^"]*changed since/);
			assert.equal((await named("Own")).text, "Newer.");

			// A dropped title is refused before anyone is asked.
			await send();
			assert.match(await done(5), /dropped an idea with this title/);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

/** A script that asks to end the ideas titled `titles` as `as`, and answers what came of it. */
const drop = (titles: readonly string[], as: "dropped" | "done" = "dropped") =>
	callAnswer("codemode", {
		code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
			const found = ${JSON.stringify(titles)}.map((title) => ideas.find((each) => each.title === title).idea);
			try {
				const done = await tools.natsume__ideas__ideas__drop({ ideas: found, as: "${as}", why: "Done already." });
				return "dropped " + done.titles.join(" and ");
			} catch (error) {
				return "kept: " + String(error.message ?? error);
			}`,
	});

test("an agent drops ideas only once a person allows it, all or none", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-drop-")));
	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas"])), TEST_MODEL_PROVIDER];
	const t = await testServer({ plugins }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const ann = await owner(t, context);
		const thingOf = (kind: typeof IdeasKind | typeof TasksKind) =>
			asServer(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: kind.name })).thing;
				return until(seeded, (id) => id !== "", within("the thing", ctx));
			});
		const [tasksThing, ideasThing] = [await thingOf(TasksKind), await thingOf(IdeasKind)];
		const script = [
			drop(["One", "Two"]),
			"Step 0.",
			drop(["One", "Two"]),
			"Step 1.",
			drop(["One", "Two"]),
			"Step 2.",
			drop(["One"], "done"),
			"Step 3.",
		];
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const ideas = withTicks(
				await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
				"manage",
			)!;
			await tasks.configure({ roots: [dir], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
			const one = await ideas.add({ title: "One", text: "First.", sources: [] }, ctx);
			const two = await ideas.add({ title: "Two", text: "Second.", sources: [] }, ctx);
			const open = async (count: number) =>
				until(ideas.open, (rows) => rows.length === count, within(`${count} open ideas`, ctx));

			const { session } = await tasks.create({ name: "Clean up", prompt: "", sources: [] }, ctx);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
			const transcript = withTicks(await conversationOf(session, ctx), "read")!;
			let turn = 0;
			const send = () => feed.submit({ parts: ["Go."], whenBusy: "followUp", requestId: `turn-${turn++}` }, ctx);
			const done = async (n: number) =>
				JSON.stringify(
					await until(
						transcript.view,
						(now) => JSON.stringify(now ?? "").includes(`"Step ${n}."`),
						within(`step ${n}`, ctx),
					),
				);
			const answer = async (allow: boolean, before = async () => {}) => {
				const request = await asked(ctx);
				const row = await (await ctx.get(Request, { request })).read!({}, ctx);
				assert.equal(row.type, DropRequest.name);
				await before();
				await (await ctx.get(Request, { request })).answer!({ answer: { allow } }, ctx);
				return row.input;
			};

			// Declined: both stay.
			await send();
			assert.deepEqual(await answer(false), {
				as: "dropped",
				why: "Done already.",
				ideas: [
					{ idea: one.idea, revision: 1, title: "One", text: "First.", sources: [] },
					{ idea: two.idea, revision: 1, title: "Two", text: "Second.", sources: [] },
				],
			});
			assert.match(await done(0), /kept: [^"]*declined/);
			await open(2);

			// One changed while the person was reading: neither is dropped.
			await send();
			await answer(true, async () => {
				await ideas.edit({ idea: two.idea, revision: 1, title: "Two", text: "Newer.", sources: [] }, ctx);
			});
			assert.match(await done(1), /changed since the person was asked/);
			await open(2);

			await send();
			await answer(true);
			assert.match(await done(2), /dropped One and Two/);
			await open(0);
			await ideas.restore({ idea: one.idea }, ctx);
			await open(1);

			// As done, the person sees so, and so does the list.
			await send();
			assert.equal(((await answer(true)) as { as: string }).as, "done");
			await done(3);
			const ended = await until(ideas.ended, (rows) => rows.length === 2, within("both ended", ctx));
			assert.deepEqual(
				new Set(ended.map(({ title, state }) => `${title} ${state}`)),
				new Set(["One done", "Two dropped"]),
			);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
