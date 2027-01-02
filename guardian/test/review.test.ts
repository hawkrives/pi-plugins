// The two steps: the first model allows or passes on, and the second decides what the first would stop.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ask, review, type Verdict } from "../review.ts";

const says = (outcome: string, reason = "Because."): string => JSON.stringify({ outcome, reason });
/** A model that gives `answers` in order, and counts how often it was asked. */
function model(...answers: (string | Error)[]) {
	const asked: string[] = [];
	const ask: Ask = async (_system, input) => {
		asked.push(input);
		const answer = answers[asked.length - 1];
		if (answer === undefined || answer instanceof Error) throw answer ?? new Error("asked too often");
		return answer;
	};
	return { ask, asked };
}
const judge = (...asks: Ask[]): Promise<Verdict> => review(asks, "the call", undefined);

test("what the first model allows runs, and the second isn't asked", async () => {
	const [first, second] = [model(says("allow")), model()];
	assert.equal((await judge(first.ask, second.ask)).outcome, "allow");
	assert.deepEqual([first.asked, second.asked], [["the call"], []]);
});

test("what the first would stop is the second's to decide, which isn't told what the first said", async () => {
	for (const stop of ["deny", "ask"])
		for (const last of ["allow", "deny", "ask"]) {
			const second = model(says(last, "Second."));
			const verdict = await judge(model(says(stop, "First.")).ask, second.ask);
			assert.deepEqual(verdict, { outcome: last, reason: "Second." });
			assert.deepEqual(second.asked, ["the call"]);
		}
});

test("with one model, its word stands", async () => {
	assert.deepEqual(await judge(model(says("deny", "No.")).ask), { outcome: "deny", reason: "No." });
});

test("a model that fails or answers nonsense passes the call on, and the last one leaves it to a person", async () => {
	for (const bad of [new Error("down"), "I think so?", says("maybe"), '{"outcome":'])
		assert.equal((await judge(model(bad).ask, model(says("allow")).ask)).outcome, "allow");
	assert.equal((await judge(model(says("deny")).ask, model(new Error("down")).ask)).outcome, "ask");
	assert.equal((await judge(model("nonsense").ask)).outcome, "ask");
	assert.equal((await judge()).outcome, "ask");
});

test("words around the answer don't matter", async () => {
	assert.equal((await judge(model(`Here:\n\`\`\`json\n${says("allow")}\n\`\`\``).ask)).outcome, "allow");
});

test("a stopped run stops the check, and asks nobody", async () => {
	const stop = new AbortController();
	const ask: Ask = async () => {
		stop.abort();
		throw new Error("aborted");
	};
	await assert.rejects(review([ask, model(says("allow")).ask], "the call", stop.signal), { name: "AbortError" });
});
