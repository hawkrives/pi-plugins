import assert from "node:assert/strict";
import { test } from "node:test";
import { titleModel, titleOf } from "../title.ts";

test("a title is one short line, without the marks a model puts around it", () => {
	assert.equal(titleOf('\n## "Fix the login redirect."\nMore words.'), "Fix the login redirect");
	assert.equal(titleOf("**ABC-12 Cache thumbnails**"), "ABC-12 Cache thumbnails");
	// Cut between words, so that a number after it still shows in the folder's name.
	assert.equal(
		titleOf("When you go to create a new task I think rather than having a name field"),
		"When you go to create a new task I think rather",
	);
	assert.equal(titleOf("x".repeat(80)), "x".repeat(50));
	assert.equal(titleOf(" \n "), "");
});

const model = (id: string, price: number) => ({
	model: id as never,
	name: id,
	reasoning: false,
	thinkingLevels: ["off" as const],
	contextWindow: 1,
	cost: { input: price, output: price, cacheRead: 0, cacheWrite: 0 },
});
const row = (provider: string, ...models: ReturnType<typeof model>[]) => ({
	provider: provider as never,
	name: provider,
	providerName: provider,
	models,
});

test("the newest Haiku of the chosen provider names a task, else its cheapest model", () => {
	const rows = [
		row("other", model("free", 0)),
		row("anthropic", model("claude-opus", 25), model("claude-3-haiku", 1), model("claude-haiku-4-5", 5)),
		row("openai", model("gpt", 10), model("gpt-nano", 1)),
	];
	const chosen = (provider: string) => ({
		provider: provider as never,
		model: "x" as never,
		thinking: "high" as const,
	});
	assert.deepEqual(titleModel(rows, chosen("anthropic")), {
		provider: "anthropic",
		model: "claude-haiku-4-5",
		thinking: "off",
	});
	assert.equal(titleModel(rows, chosen("openai"))?.model, "gpt-nano");
	// The prompt goes to no provider but the one the person chose.
	assert.equal(titleModel(rows, chosen("gone")), undefined);
	assert.equal(titleModel(undefined, chosen("openai")), undefined);
	assert.equal(titleModel(rows, null), undefined);
});
