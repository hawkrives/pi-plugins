// What is suggested of the ideas, in the store alone: what is taken, what a yes does and when a suggestion goes.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetHost,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { Suggested } from "../contract.server.ts";
import { IdeasStore, serveStore } from "../store.ts";

test("suggestions are taken, accepted, declined, and go when an idea changes", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-ideas-suggestions-"));
	const kept = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, "store.db"))), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store: kept,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		const facet = defineFacet((each) => serveStore(each as FacetHost<PiRoamPrincipal>));
		await host.load([{ name: "ideas", facet }], context);
		await host.root(async (ctx) => {
			const store = await ctx.get(IdeasStore, {});
			const add = async (title: string, sources: string[] = ["/a"]) =>
				(await store.add({ draft: { title, text: `Do ${title}.`, sources }, session: "", by: "Ann" }, ctx)).idea;
			const read = async (idea: string) => (await store.read({ idea }, ctx))[0]!;
			const at = async (idea: string) => ({ idea, revision: (await read(idea)).revision });
			let marks = 0;
			const make = (
				kind: Suggested["kind"],
				ideas: Suggested["ideas"],
				more: Partial<Suggested> = {},
			): Suggested => ({
				kind,
				ideas: [...ideas],
				keep: "",
				title: "",
				text: "",
				why: "Because.",
				evidence: [],
				mark: `m${marks++}`,
				...more,
			});
			const suggest = async (suggested: Suggested) =>
				(await store.suggest({ suggestions: [suggested], dry: false }, ctx))[0]!.refused;
			/** The suggestions that wait, which are `count`. */
			const shown = async (count: number) => {
				const { items } = await store.suggestions.waiting.page({}, 10, ctx);
				assert.equal(items.length, count);
				return items;
			};

			// Done: kept as is, the same isn't suggested again until the idea changes.
			const one = await add("One");
			const done = make("done", [await at(one)], { mark: "same" });
			assert.equal(await suggest(done), "");
			assert.match(await suggest(make("done", [await at(one)])), /another suggestion/);
			assert.deepEqual(await store.suggested({}, ctx), [one]);
			await store.decline({ suggestion: (await shown(1))[0]!.suggestion }, ctx);
			await shown(0);
			assert.match(await suggest(done), /suggested before/);
			await store.edit({ idea: one, revision: 1, draft: { title: "One", text: "More.", sources: ["/a"] } }, ctx);
			assert.match(await suggest(done), /changed/);
			assert.equal(await suggest({ ...done, ideas: [await at(one)] }), "");
			await store.accept({ suggestion: (await shown(1))[0]!.suggestion, title: "", text: "" }, ctx);
			assert.equal((await read(one)).state, "done");
			await shown(0);

			// About something that is gone: dropped, so that agents don't record it again.
			const old = await add("Old");
			assert.equal(await suggest(make("obsolete", [await at(old)])), "");
			await store.accept({ suggestion: (await shown(1))[0]!.suggestion, title: "", text: "" }, ctx);
			assert.equal((await read(old)).state, "dropped");

			// Trimmed, as the person left it, and marked as a model's words.
			const two = await add("Two");
			const same = make("trim", [await at(two)], { keep: two, title: "Two", text: "Do Two." });
			assert.match(await suggest(same), /changes nothing/);
			assert.match(await suggest({ ...same, text: "Do\u{200b} it." }), /hidden/);
			assert.equal(await suggest({ ...same, text: "The rest." }), "");
			await store.accept({ suggestion: (await shown(1))[0]!.suggestion, title: "Two", text: "Only the rest." }, ctx);
			assert.deepEqual(
				[(await read(two)).text, (await read(two)).rewritten, (await read(two)).state],
				["Only the rest.", true, "open"],
			);

			// Merged: one says it all, the other goes, and comes back with its own words.
			const three = await add("Three");
			const elsewhere = await add("Elsewhere", ["/b"]);
			const both = { keep: two, title: "Three", text: "Do both." };
			assert.match(
				await suggest(make("merge", [await at(two), await at(elsewhere)], both)),
				/different repositories/,
			);
			assert.equal(await suggest(make("merge", [await at(two), await at(three)], both)), "");
			await store.accept({ suggestion: (await shown(1))[0]!.suggestion, title: "Three", text: "Do both." }, ctx);
			assert.deepEqual([(await read(three)).state, (await read(three)).into], ["merged", two]);
			assert.equal((await read(two)).text, "Do both.");
			await assert.rejects(store.restore({ idea: three }, ctx), /title already/);
			await store.edit({ idea: two, revision: 3, draft: { title: "Both", text: "Do both.", sources: ["/a"] } }, ctx);
			await store.restore({ idea: three }, ctx);
			assert.deepEqual([(await read(three)).text, (await read(three)).into], ["Do Three.", ""]);

			// A started idea covers an open one: only the open one goes, and the started one is left alone.
			await store.started({ idea: two, revision: (await read(two)).revision, task: "s" }, ctx);
			const covered = [await at(two), await at(three)];
			assert.match(await suggest(make("merge", covered, { ...both, title: "New" })), /started/);
			assert.match(await suggest(make("merge", covered, { keep: three, title: "New", text: "x" })), /isn't open/);
			assert.equal(await suggest(make("merge", covered, { keep: two })), "");
			const before = await read(two);
			await store.accept({ suggestion: (await shown(1))[0]!.suggestion, title: "", text: "" }, ctx);
			assert.deepEqual(await read(two), before);
			assert.equal((await read(three)).into, two);

			// Any change of an idea takes what was suggested of it away.
			const four = await add("Four");
			assert.equal(await suggest(make("done", [await at(four)])), "");
			const [gone] = await shown(1);
			await store.end({ idea: four, as: "dropped" }, ctx);
			await shown(0);
			await assert.rejects(store.accept({ suggestion: gone!.suggestion, title: "", text: "" }, ctx), /gone/);

			// Questions: answered, they are worked in once, and a text without answers isn't taken.
			const six = await add("Six");
			const questions = [
				{ question: "What for?", options: ["Speed", "Order"] },
				{ question: "For whom?", options: [] },
			];
			const clarified = async () =>
				make("clarify", [await at(six)], { keep: six, title: "Six", text: "Do Six, for speed." });
			const ask = async () => (await store.ask({ ...(await at(six)), questions }, ctx)).refused;
			const state = async () => (await store.asked({}, ctx)).find(({ idea }) => idea === six)?.state;
			assert.match(await suggest(await clarified()), /aren't answered/);
			assert.equal(await ask(), "");
			assert.match(await ask(), /already/);
			assert.equal(await store.waiting({}, ctx), 1);
			await assert.rejects(store.answer({ idea: six, answers: ["", " "] }, ctx), /at least one/);
			await store.answer({ idea: six, answers: ["Speed", ""] }, ctx);
			assert.equal(await store.waiting({}, ctx), 0);
			// One more round, and no third.
			assert.equal(await ask(), "");
			await store.answer({ idea: six, answers: ["Yes", "Me"] }, ctx);
			assert.match(await ask(), /already/);
			assert.deepEqual(
				(await store.asked({}, ctx)).find(({ idea }) => idea === six)!.questions.map(({ answer }) => answer),
				["Speed", "", "Yes", "Me"],
			);
			assert.equal(await suggest(await clarified()), "");
			await store.accept(
				{ suggestion: (await shown(1))[0]!.suggestion, title: "Six", text: "Do Six, for speed." },
				ctx,
			);
			assert.equal((await read(six)).text, "Do Six, for speed.");
			// Settled by its own answers; free again once the person changes it. Left rough, it stays so until then.
			assert.equal(await state(), "settled");
			const edit = async (text: string) =>
				store.edit({ ...(await at(six)), draft: { title: "Six", text, sources: ["/a"] } }, ctx);
			await edit("Other.");
			assert.equal(await state(), undefined);
			assert.equal(await ask(), "");
			await store.leaveRough({ idea: six }, ctx);
			assert.match(await ask(), /already/);
			assert.equal(await store.waiting({}, ctx), 0);

			// Dry: says what it would take, and keeps nothing.
			const five = await add("Five");
			assert.deepEqual(await store.suggest({ suggestions: [make("done", [await at(five)])], dry: true }, ctx), [
				{ refused: "" },
			]);
			assert.deepEqual(await store.suggested({}, ctx), []);
		}, context);
	} finally {
		await host.close(context);
		await kept.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
