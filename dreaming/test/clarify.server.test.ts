// Questions about a rough idea on a real Pi: asked, answered by the person, and worked in the next time.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { IdeasKind } from "../../ideas/contract.ts";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { type Board, DreamingKind, FIRST_SETTINGS } from "../contract.ts";
import { modelStub } from "./stubs.ts";
import { asServer, stubProvider } from "./world.ts";

// Three days of rest are a quarter of a second.
process.env.PI_DREAMING_TIME_SCALE = "0.000001";

test("asks about a rough idea, and works the person's answer in", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-dreaming-clarify-")));
	const model = await modelStub((system, input) => {
		if (system.includes("find the one")) {
			const questions = [{ question: "What should it save?", options: ["Memory", "Work"] }];
			return JSON.stringify({ rough: { idea: input.ideas[0].id, questions }, clear: [] });
		}
		if (system.includes("answered questions")) {
			const [{ answer }] = input.answers;
			return JSON.stringify({
				title: input.title,
				text: `Suspend a session to save ${answer}.`,
				questions: [],
				why: "Why.",
			});
		}
		return JSON.stringify({ done: [], duplicates: [] });
	});
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks", "ideas", "dreaming"]) }, context);
	try {
		const ann = await owner(t, context);
		const thingOf = (kind: KindName) =>
			asServer(t, async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind })).thing;
				return until(seeded, (id) => id !== "", within("the thing", ctx)) as Promise<never>;
			});
		const provider = await stubProvider(t, model.url);
		const [tasksThing, ideasThing, thing] = [
			await thingOf(TasksKind.name),
			await thingOf(IdeasKind.name),
			await thingOf(DreamingKind.name),
		];
		await (await t.client(ann, context)).root(async (ctx) => {
			const at = { workspace: PI_WORKSPACE } as const;
			const tasks = withTicks(await ctx.get(TasksKind.contract, { ...at, thing: tasksThing }), "manage")!;
			await tasks.configure({ roots: [dir], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
			// The stand-in is a provider with its own configuration: it is asked for through a task's session.
			await tasks.create({ name: "Elsewhere", prompt: "", sources: [] }, ctx);
			const ideas = withTicks(await ctx.get(IdeasKind.contract, { ...at, thing: ideasThing }), "manage")!;
			const dreaming = withTicks(await ctx.get(DreamingKind.contract, { ...at, thing }), "manage")!;
			const { idea } = await ideas.add({ title: "Suspend a session", text: "Like ctrl-Z.", sources: [] }, ctx);
			await dreaming.configure(
				{
					...FIRST_SETTINGS,
					model: { provider, model: ids.model("stub-1"), thinking: "off" },
					review: { on: false, repos: [], loose: true, clarify: true },
				},
				ctx,
			);
			const ran = (what: string, ready: (board: Board) => boolean) =>
				until(dreaming.board, (now) => now.running === "" && ready(now), within(what, ctx));
			await ran("the ideas", (now) => now.hasIdeas);
			await new Promise((rested) => setTimeout(rested, 1000));

			// A preview shows the questions and asks nobody.
			await dreaming.review({ preview: true }, ctx);
			const preview = (await ran("a preview", (now) => now.reviewPreview !== null)).reviewPreview!;
			assert.equal(preview.error, "");
			assert.deepEqual(preview.asked, [{ title: "Suspend a session", questions: ["What should it save?"] }]);

			await dreaming.review({ preview: false }, ctx);
			assert.equal((await ran("a review", (now) => now.reviews.length === 1)).reviews[0]!.error, "");
			const [asked] = await until(ideas.questions, (rows) => rows.length === 1, within("the questions", ctx));
			assert.deepEqual([asked!.idea, asked!.questions[0]!.options], [idea, ["Memory", "Work"]]);
			await ideas.answer({ idea, answers: ["memory, mostly"] }, ctx);
			await until(ideas.questions, (rows) => rows.length === 0, within("no questions", ctx));

			await dreaming.review({ preview: false }, ctx);
			assert.equal((await ran("another", (now) => now.reviews.length === 2)).reviews[0]!.error, "");
			const [made] = await until(ideas.suggestions, (rows) => rows.length === 1, within("the text", ctx));
			assert.deepEqual([made!.kind, made!.text], ["clarify", "Suspend a session to save memory, mostly."]);
			assert.equal(ideas.open.value[0]!.text, "Like ctrl-Z.");
		}, context);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
