import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { defineExtension, loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { appendToBody, cacheExpiry, LastRequests, type PromptCache } from "../last-requests.ts";
import { summaryHooks } from "../summary.ts";
import { type Body, LONG, lastText, MODEL, OUTPUT, type World, world } from "./world.ts";

const MINUTE = 60_000;
const TAIL = /Stop working on the task now/;
const COLD = /^<conversation>/;

describe("a summary from the prompt cache", () => {
	let w: World;
	let requests: LastRequests;
	let cache: PromptCache;
	let now: number;
	beforeEach(async () => {
		cache = { retention: "short", warm: false };
		now = Date.now();
		w = await world((harness) => {
			requests = new LastRequests({ harness, promptCache: () => cache, now: () => now });
			return [
				defineExtension({
					name: "test.summary",
					hooks: [...requests.hooks, ...summaryHooks({ harness, requests, onlyFromCache: () => false })],
				}),
			];
		});
		await w.ask(`Fix the parser. ${LONG}`);
		await w.ask("And the printer.");
		w.answer(() => ({ text: "<analysis>Hm.</analysis><summary>The parser is fixed.</summary>" }));
	});
	afterEach(async () => {
		requests.close();
		await w.close();
	});
	const asked = (from: number) => w.bodies.slice(from).map(lastText);

	it("repeats the last request to the letter, and asks for the summary after it", async () => {
		const last = w.bodies.at(-1)!;
		const before = await w.spent();
		await w.compact("Keep the names.");
		const { messages, ...rest } = w.bodies.at(-1)!;
		const { messages: sent, ...same } = last;
		assert.deepEqual(rest, same);
		assert.deepEqual(messages.slice(0, sent.length), sent);
		const added = messages.slice(sent.length);
		// The model's answer, the request, and the thinking level for its answer, as every turn has it.
		assert.deepEqual(
			added.map(({ role }) => role),
			["assistant", "user", "system"],
		);
		assert.deepEqual(added.at(-1), sent.at(-1));
		assert.doesNotMatch(JSON.stringify(added), /cache_control/);
		assert.match(lastText(w.bodies.at(-1)!), TAIL);
		assert.match(lastText(w.bodies.at(-1)!), /Primary Request and Intent[\s\S]*Keep the names\./);
		assert.match(await w.left(), /The parser is fixed\./);
		assert.equal((await w.spent()) - before, OUTPUT);
	});

	it("is asked with the conversation as text once the cache expired", async () => {
		const from = w.bodies.length;
		now += 5 * MINUTE;
		await w.compact();
		const [text, ...more] = asked(from);
		assert.match(text!, COLD);
		assert.equal(more.length, 0);
	});

	it("is asked from the cache for as long as Pi keeps it warm", async () => {
		cache = { retention: "short", warm: true };
		// From about 100,000 tokens on, keeping it warm costs less than it saves.
		await w.ask(LONG.repeat(4));
		const from = w.bodies.length;
		now += 30 * MINUTE;
		await w.compact();
		assert.match(asked(from)[0]!, TAIL);
	});

	it("is asked with the conversation as text when the cached request fails, which is reported", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const from = w.bodies.length;
		w.answer((body: Body) => (TAIL.test(lastText(body)) ? { status: 400 } : { text: "<summary>Cold.</summary>" }));
		await w.compact();
		assert.deepEqual(
			asked(from).map((text) => (TAIL.test(text) ? "cached" : COLD.test(text) ? "cold" : text)),
			["cached", "cold"],
		);
		assert.match(await w.left(), /Cold\./);
		assert.equal(reported.mock.callCount(), 1);
	});

	it("is asked from the cache only once for a request", async () => {
		await w.compact();
		const from = w.bodies.length;
		await w.compact();
		assert.ok(asked(from).every((text) => !TAIL.test(text)));
	});

	it("is asked with the conversation as text on another model", async () => {
		await w.root.configure({ model: { provider: "anthropic", modelId: "claude-sonnet-5-6" } }, context);
		const from = w.bodies.length;
		await w.compact();
		assert.match(asked(from)[0]!, COLD);
	});
});

describe("when a request's cache entry expires", () => {
	const model = async () => (await loadProvider("anthropic"))!.getModels().find(({ id }) => id === MODEL)!;

	it("is its lifetime, without warming", async () => {
		assert.equal(cacheExpiry(await model(), { retention: "short", warm: false }, 500_000, 0), 5 * MINUTE);
		assert.equal(cacheExpiry(await model(), { retention: "long", warm: false }, 500_000, 0), 60 * MINUTE);
	});

	it("counts the refreshes of half an hour with warming", async () => {
		// Six refreshes, 270 seconds apart, and then a lifetime.
		const expiry = cacheExpiry(await model(), { retention: "short", warm: true }, 500_000, 0);
		assert.equal(expiry, 6 * 270_000 + 5 * MINUTE);
	});

	it("is its lifetime for a prompt too small to keep warm", async () => {
		assert.equal(cacheExpiry(await model(), { retention: "short", warm: true }, 1_000, 0), 5 * MINUTE);
	});
});

describe("appending to a request", () => {
	it("knows where OpenAI and Gemini keep the messages", () => {
		assert.deepEqual(appendToBody("openai-responses", { prompt_cache_key: "s", input: [1] }, { input: [2] }), {
			prompt_cache_key: "s",
			input: [1, 2],
		});
		assert.deepEqual(appendToBody("google-generative-ai", { contents: [1] }, { contents: [2] }), {
			contents: [1, 2],
		});
	});

	it("is not done for an API or a body it doesn't know", () => {
		assert.equal(appendToBody("bedrock-converse-stream", { messages: [1] }, { messages: [2] }), undefined);
		assert.equal(appendToBody("anthropic-messages", { prompt: "x" }, { messages: [2] }), undefined);
	});
});
