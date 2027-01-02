import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { summaryHooks } from "../summary.ts";
import { type Body, LONG, lastText, OUTPUT, type World, world } from "./world.ts";

const OURS = /Primary Request and Intent/;
const DURABLES = /structured context checkpoint summary/;
const isSummary = (body: Body) => OURS.test(lastText(body)) || DURABLES.test(lastText(body));

describe("a compaction's summary", () => {
	let w: World;
	beforeEach(async () => {
		w = await world((harness) => [
			defineExtension({
				name: "test.summary",
				hooks: summaryHooks({ harness, requests: { take: () => undefined }, onlyFromCache: () => false }),
			}),
		]);
		await w.ask(`Fix the parser. ${LONG}`);
		await w.ask("And the printer.");
	});
	afterEach(() => w.close());

	it("has Claude Code's sections, and only the summary of them is kept", async () => {
		w.answer(() => ({ text: "<analysis>Hm.</analysis><summary>The parser is fixed.</summary>" }));
		await w.compact("Keep the names.");
		assert.match(lastText(w.bodies.at(-1)!), OURS);
		assert.match(lastText(w.bodies.at(-1)!), /Keep the names\./);
		const left = await w.left();
		assert.match(left, /The parser is fixed\./);
		assert.doesNotMatch(left, /Hm\.|Fix the parser/);
	});

	it("counts in the conversation's usage", async () => {
		const before = await w.spent();
		w.answer(() => ({ text: "<summary>Done.</summary>" }));
		await w.compact();
		assert.equal((await w.spent()) - before, OUTPUT);
	});

	it("stops when the compaction is cancelled", async () => {
		const asked = Promise.withResolvers<void>();
		const never = Promise.withResolvers<{ text: string }>();
		w.answer(() => {
			asked.resolve();
			return never.promise;
		});
		const task = await w.root.compact(undefined, context);
		await asked.promise;
		// The abort itself waits for the summary to stop.
		const settled = w.harness
			.abortTask(task, context)
			.then(() => w.harness.waitForTask(task, context))
			.then(({ state }) => state.outcome.status);
		try {
			assert.equal(await Promise.race([settled, sleep(5_000, "still asking")]), "aborted");
			await w.dropped;
		} finally {
			never.resolve({ text: "<summary>Too late.</summary>" });
		}
		assert.equal(w.bodies.filter(isSummary).length, 1);
	});

	it("is Durable's when ours fails, which is reported", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		w.answer((body) => (OURS.test(lastText(body)) ? { status: 400 } : { text: "Durable's summary." }));
		await w.compact();
		assert.match(await w.left(), /Durable's summary\./);
		assert.equal(reported.mock.callCount(), 1);
		assert.match(String(reported.mock.calls[0]!.arguments.join(" ")), /autocompact: [\s\S]*refused/);
	});
});
