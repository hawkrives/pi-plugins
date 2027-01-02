// What becomes of a person's notes when the agent hands over a newer version before the review was sent.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { refused, testServer } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { PlanStore } from "../store.ts";

test("notes follow their lines to a newer version, and stay on the old one where it changed", async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-plan-store-")));
	const server = await testServer({ plugins: await installed(dir, ["plan-review"]) }, context);
	try {
		await server.host.root(async (ctx) => {
			const store = await ctx.get(PlanStore, {});
			const at = { session: "s1", plan: "d1" };
			const submit = (text: string) => store.submit({ ...at, name: "Plan", text }, ctx);
			const read = (person = "ann") => store.read({ ...at, person }, ctx);
			const note = { ...at, person: "ann", words: "" };
			assert.equal((await submit("1. One\n2. Two\n")).round, 1);
			// The same again, unread: still the first.
			assert.equal((await submit("1. One\n2. Two\n")).round, 1);
			await store.add({ ...note, round: 1, start: 1, end: 1, text: "On one" }, ctx);
			await store.add({ ...note, round: 1, start: 2, end: 2, text: "On two" }, ctx);

			assert.equal((await submit("1. Zero\n2. One\n3. Too\n")).round, 2);
			// Written while the newer version came in.
			await store.add({ ...note, round: 1, start: 1, end: 1, text: "Late on one" }, ctx);
			await store.add({ ...note, round: 1, start: 2, end: 2, text: "Late on two" }, ctx);
			const { plan, notes } = await read();
			assert.deepEqual([plan.round, plan.since, plan.verdict], [2, 0, ""]);
			assert.deepEqual(
				notes.map(({ round, start, quote, text }) => [round, start, quote, text]),
				[
					[2, 2, "2. One", "On one"],
					[1, 2, "2. Two", "On two"],
					[2, 2, "2. One", "Late on one"],
					[1, 2, "2. Two", "Late on two"],
				],
			);
			assert.deepEqual((await read("leo")).notes, []);

			const sent = notes.slice(0, 2).map((each) => each.note);
			await store.settle({ ...at, round: 2, verdict: "changes", by: "Ann", notes: sent }, ctx);
			assert.equal((await read()).notes.length, 2);
			await submit("1. Zero\n2. One\n3. Two\n");
			assert.deepEqual([(await read()).plan.round, (await read()).plan.since], [3, 2]);

			// The same text after a verdict is a version of its own: the agent may ask again.
			await store.settle({ ...at, round: 3, verdict: "changes", by: "Ann", notes: [] }, ctx);
			assert.equal((await submit("1. Zero\n2. One\n3. Two\n")).round, 4);

			await store.clear({ session: "s1" }, ctx);
			await refused(read(), "invalid");
			await refused(store.text({ ...at, round: 1 }, ctx), "invalid");
		}, context);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
