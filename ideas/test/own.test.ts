import assert from "node:assert/strict";
import { test } from "node:test";
import type { Idea } from "../contract.ts";
import { problem, promptOf, revealed, titleKey } from "../own.ts";

test("revealed text hides nothing", () => {
	for (const [hidden, shown] of [
		["a\u{202e}b", "a\\u{202e}b"],
		["a\u{200b}b", "a\\u{200b}b"],
		["a\u{e0041}b", "a\\u{e0041}b"],
		["a\u{e0100}b", "a\\u{e0100}b"],
		["a\u{1bca0}b", "a\\u{1bca0}b"],
		["a\u{1d173}b", "a\\u{1d173}b"],
		["a\u{1b}[2J", "a\\u{1b}[2J"],
		["\u{301}a", "\\u{301}a"],
		["a\n\u{301}", "a\n\\u{301}"],
		["a\r\nb", "a\\u{d}\nb"],
		["e\u{301}\u{301}\u{301}\u{301}\u{301}", "e\u{301}\u{301}\u{301}\u{301}\\u{301}"],
	] as const) {
		assert.equal(revealed(hidden), shown);
	}
	for (const plain of ["Déjà vu, 日本語, ✔️ – “ok”\nsecond line", "e\u{302}\u{301}", "❤️👍🏽🇳🇱"]) {
		assert.equal(revealed(plain), plain);
	}
});

test("what makes an idea, and what its agent is sent", () => {
	assert.equal(problem("Fix it", "Do."), undefined);
	for (const [title, text] of [
		["", "Do."],
		["!!!", "Do."],
		["two\nlines", "Do."],
		["x".repeat(81), "Do."],
		["Fix it", ""],
		["Fix it", "a\0b"],
		["Fix it", "é".repeat(9000)],
	] as const) {
		assert.notEqual(problem(title, text), undefined, title);
	}
	assert.equal(titleKey("Retry the fetch!"), titleKey("retry  THE fetch"));
	const idea = { session: "", by: "Ann", createdAt: Date.UTC(2026, 11, 24, 9), text: "Do it." } as Idea;
	assert.equal(promptOf(idea), "Do it.");
	assert.equal(
		promptOf({ ...idea, session: "s", by: "Fix login" }),
		'This task began as an idea that the agent of session "Fix login" recorded on 2026-12-24. The person chose to start it. Check that it still applies before you change anything.\n\nDo it.',
	);
	// The person's own, once a model wrote it anew, no longer goes as their words.
	assert.match(promptOf({ ...idea, rewritten: true }), /that the person recorded .* A model wrote its text anew/);
});
