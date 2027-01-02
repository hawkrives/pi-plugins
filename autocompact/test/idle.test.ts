import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { defineExtension, loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { IdleCompaction } from "../idle.ts";
import { LastRequests } from "../last-requests.ts";
import { expectedSaving, pays } from "../savings.ts";
import { summaryHooks } from "../summary.ts";
import { LONG, MODEL, type World, world } from "./world.ts";

const MINUTE = 60_000;
/** About 400,000 tokens, which pay at the model's prices. */
const LARGE = LONG.repeat(16);

describe("an idle conversation", () => {
	let w: World;
	let idle: IdleCompaction;
	let requests: LastRequests;
	let now: number;
	let wanted: boolean;
	let busy: number;
	/** The countdown under way. */
	let timer: { readonly ms: number; run(): void } | undefined;
	beforeEach(async () => {
		now = Date.now();
		wanted = true;
		busy = 0;
		timer = undefined;
		w = await world((harness) => {
			requests = new LastRequests({
				harness,
				promptCache: () => ({ retention: "short", warm: false }),
				now: () => now,
			});
			idle = new IdleCompaction({
				harness,
				requests,
				wanted: () => wanted,
				busy: (delta) => {
					busy += delta;
				},
				now: () => now,
				after: (ms, run) => {
					const mine = { ms, run };
					timer = mine;
					return () => {
						if (timer === mine) timer = undefined;
					};
				},
			});
			const summaries = summaryHooks({ harness, requests, onlyFromCache: (id) => idle.compacting(id) });
			return [defineExtension({ name: "test.idle", hooks: [...requests.hooks, ...idle.hooks, ...summaries] })];
		});
		w.answer(() => ({ text: "<summary>The parser is fixed.</summary>" }));
	});
	afterEach(async () => {
		idle.close();
		requests.close();
		await w.close();
	});

	const until = async (done: () => boolean) => {
		while (!done()) await sleep(5);
	};
	/** Says something large, and waits for the countdown. */
	const counting = async () => {
		const before = timer;
		await w.ask(LARGE);
		await until(() => timer !== undefined && timer !== before);
		assert.equal(busy, 1);
		return timer!;
	};
	/** Lets the countdown run out, and waits for what it does. */
	const runOut = async ({ ms, run }: { readonly ms: number; run(): void }) => {
		now += ms;
		run();
		await until(() => busy === 0 && !idle.compacting(w.root.id));
	};
	/** Time for a countdown that must not start: its reads are of memory. */
	const settled = () => sleep(100);

	it("is compacted a minute before its cache entry expires", async () => {
		const timer = await counting();
		assert.ok(timer.ms <= 4 * MINUTE && timer.ms > 3.5 * MINUTE, `${timer.ms}`);
		// What was said last is kept, so there is something before it.
		await runOut(timer);
		assert.equal(w.bodies.length, 1, "nothing to compact yet");
		await runOut(await counting());
		assert.match(await w.left(), /The parser is fixed\./);
		assert.match(JSON.stringify(w.bodies.at(-1)!.messages.slice(-2)), /Stop working on the task now/);
	});

	it("is left alone when it is small, and where nobody asked for it", async () => {
		await w.ask("Hello.");
		await settled();
		assert.equal(timer, undefined);
		wanted = false;
		await w.ask(LARGE);
		await settled();
		assert.equal(timer, undefined);
		assert.equal(busy, 0);
	});

	it("is left alone when that was turned off meanwhile", async () => {
		await counting();
		const second = await counting();
		const asked = w.bodies.length;
		wanted = false;
		await runOut(second);
		assert.equal(w.bodies.length, asked);
	});

	it("is left alone once somebody continues it", async () => {
		const first = await counting();
		await counting();
		assert.notEqual(timer, first);
		assert.equal(busy, 1);
	});

	it("stays as it is when the cached request fails, rather than being sent again", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		await counting();
		const second = await counting();
		const asked = w.bodies.length;
		const before = await w.left();
		w.answer(() => ({ status: 400 }));
		await runOut(second);
		assert.equal(w.bodies.length, asked + 1);
		assert.equal(reported.mock.callCount(), 1);
		assert.equal(await w.left(), before);
	});

	it("is left alone when it is compacted by hand first", async () => {
		await counting();
		await counting();
		await w.harness.waitForTask(await w.root.compact(undefined, context), context);
		assert.equal(timer, undefined);
		assert.equal(busy, 0);
	});
});

describe("what an idle compaction saves", () => {
	it("grows with the conversation, from a loss", async () => {
		const model = (await loadProvider("anthropic"))!.getModels().find(({ id }) => id === MODEL)!;
		// 400,000 tokens: half of writing them ($2.00) less writing what is kept ($0.19), less the summary ($0.24).
		assert.equal(expectedSaving(model, 400_000).toFixed(3), "0.665");
		assert.ok(expectedSaving(model, 20_000) < 0);
		assert.equal(pays(model, 200_000), false);
		assert.equal(pays(model, 400_000), true);
	});

	it("is nothing for a model without prices", async () => {
		const model = (await loadProvider("anthropic"))!.getModels()[0]!;
		const free = { ...model, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
		assert.equal(pays(free, 900_000), false);
	});
});
