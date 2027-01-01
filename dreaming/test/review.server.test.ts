// A review on a real Pi, with a real clone and a stand-in for the model: what it may read, and what reaches the Ideas.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	RequestInbox,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { IdeasKind } from "../../ideas/contract.ts";
import { TasksKind } from "../../tasks/contract.ts";
import { clone, sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { type Board, DreamingKind, FIRST_SETTINGS, type Settings } from "../contract.ts";
import { modelStub } from "./stubs.ts";
import { asServer, stubProvider } from "./world.ts";

process.env.PI_DREAMING_TIME_SCALE = "0.001";

const LINE = "for (let tries = 0; tries < 3; tries++) {";

test("reviews the ideas of ticked repositories, and suggests what main proves", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-dreaming-review-")));
	// biome-ignore lint/suspicious/noExplicitAny: what the model is sent.
	const shortlists: any[] = [];
	const model = await modelStub((system, input) => {
		if (system.includes("look at closer")) {
			shortlists.push(input);
			const retry = input.ideas.find(({ title }: { title: string }) => title === "Retry the fetch");
			// The last night has a loose idea alone.
			if (retry === undefined) return JSON.stringify({ done: [], duplicates: [] });
			const [commit] = input.repos[0].commits;
			return JSON.stringify({
				done: [{ idea: retry.id, files: [], commits: [`R1:${commit.split(" ")[0]}`] }],
				duplicates: [],
			});
		}
		const parts = [{ asks: "Retry", has: true, file: "R1:src/fetch.ts", quote: LINE }];
		return JSON.stringify({ verdict: "done", parts, why: "The fetch is retried." });
	});
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks", "ideas", "dreaming"]) }, context);
	try {
		const api = clone(dir, "api");
		const secret = clone(dir, "secret");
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
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" },
				ctx,
			);
			// The stand-in is a provider with its own configuration: it is asked for through a task's session.
			await tasks.create({ name: "Elsewhere", prompt: "", sources: [] }, ctx);
			const ideas = withTicks(await ctx.get(IdeasKind.contract, { ...at, thing: ideasThing }), "manage")!;
			const { idea } = await ideas.add({ title: "Retry the fetch", text: "Retry it thrice.", sources: [api] }, ctx);
			await ideas.add({ title: "Private plan", text: "Nobody's business.", sources: [secret] }, ctx);
			await ideas.add({ title: "Loose thought", text: "Hm.", sources: [] }, ctx);

			// The work is done after the idea was recorded, and is on the remote's main.
			mkdirSync(join(api, "src"));
			writeFileSync(join(api, "src/fetch.ts"), `export function get() {\n\t${LINE}\n\t}\n}\n`);
			sh(api, "git", "add", ".");
			sh(api, "git", "-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-m", "fetch: retry");
			sh(api, "git", "push", "origin", "main");
			sh(api, "jj", "git", "init", "--colocate");

			const dreaming = withTicks(await ctx.get(DreamingKind.contract, { ...at, thing }), "manage")!;
			const board = (what: string, ready: (board: Board) => boolean) =>
				until(dreaming.board, (now) => now.running === "" && ready(now), within(what, ctx));
			const settings: Settings = {
				...FIRST_SETTINGS,
				model: { provider, model: ids.model("stub-1"), thinking: "off" } as ModelChoice,
				// Told at once: the hour that began a while ago.
				tellAt: `${String((new Date().getHours() + 23) % 24).padStart(2, "0")}:00`,
				review: { on: false, repos: [api], loose: false, clarify: false },
			};
			await dreaming.configure(settings, ctx);
			await board("the ideas", (now) => now.hasIdeas);

			// A preview says what it would suggest, and suggests nothing.
			await dreaming.review({ preview: true }, ctx);
			const preview = (await board("a preview", (now) => now.reviewPreview !== null)).reviewPreview!;
			assert.equal(preview.error, "");
			assert.deepEqual(preview.skipped, []);
			assert.deepEqual(
				preview.suggestions.map(({ kind, titles }) => [kind, titles]),
				[["done", ["Retry the fetch"]]],
			);
			assert.equal((await until(ideas.open, (rows) => rows.length === 3, within("the ideas", ctx))).length, 3);
			assert.deepEqual([...ideas.suggestions.value], []);

			// Only the ticked repository's idea is sent.
			const sent = JSON.stringify(model.requests);
			assert.match(sent, /Retry it thrice/);
			assert.doesNotMatch(sent, /Private plan|Loose thought/);
			assert.match(shortlists[0].repos[0].commits[0], /fetch: retry$/);

			await dreaming.review({ preview: false }, ctx);
			const first = (await board("a review", (now) => now.reviews.length === 1)).reviews[0]!;
			assert.deepEqual([first.error, first.outcome, first.suggestions.length], ["", "done", 1]);
			const [made] = await until(ideas.suggestions, (rows) => rows.length === 1, within("the suggestion", ctx));
			assert.deepEqual([made!.kind, made!.ideas], ["done", [idea]]);
			assert.deepEqual(made!.evidence, [{ part: "Retry", source: api, path: "src/fetch.ts", quote: LINE }]);

			// One line in the Inbox, with no word of Memento, which isn't set up.
			const inbox = await ctx.get(RequestInbox, {});
			await until(inbox.revision, () => true, within("the inbox", ctx));
			let rows: readonly { description: string; input: unknown }[] = [];
			while (rows.length === 0) {
				rows = (await inbox.page({ closed: false, limit: 10 }, ctx)).rows;
				await new Promise((next) => setTimeout(next, 100));
			}
			assert.deepEqual(
				rows.map(({ description, input }) => [description, input]),
				[["1 idea to review", { count: 0, url: "", ideas: 1 }]],
			);

			// It waits for its answer, and nothing else changed: nothing is asked.
			const asked = model.requests.length;
			await dreaming.review({ preview: false }, ctx);
			assert.equal((await board("another", (now) => now.reviews.length === 2)).reviews[0]!.outcome, "nothing");
			assert.equal(model.requests.length, asked);

			// At its hour, by itself. A clone that isn't jj's is named and passed over; a loose idea is now read.
			const soon = new Date(Date.now() + 61_000);
			const time = [soon.getHours(), soon.getMinutes()].map((value) => String(value).padStart(2, "0")).join(":");
			await dreaming.configure(
				{ ...settings, time, review: { on: true, repos: [api, secret], loose: true, clarify: false } },
				ctx,
			);
			const night = (await board("the night", (now) => now.reviews.length === 3)).reviews[0]!;
			assert.equal(night.trigger, "night");
			assert.deepEqual(
				night.skipped.map(({ path }) => path),
				[secret],
			);
		}, context);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
