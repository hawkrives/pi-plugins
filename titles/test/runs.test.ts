// A run of the agent's work as it is quoted, and the lines read from the model's answer.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { linesIn, runReader } from "../runs.ts";

const call = (id: string, command: string) => ({ type: "toolCall", id, name: "bash", arguments: { command } });
const thinking = (words: string) => ({ type: "thinking", thinking: words });
const text = (words: string) => ({ type: "text", text: words });
const entry = (message: object) => ({ model: [message] }) as unknown as EntryRecord;
const answer = (timestamp: number, ...content: object[]) => entry({ role: "assistant", timestamp, content });
const result = (toolCallId: string, words: string, isError = false) =>
	entry({ role: "toolResult", toolCallId, isError, content: [text(words)] });

const ENTRIES = [
	entry({ role: "user", content: "Go" }),
	answer(1, thinking("first of all"), text("I'll look."), call("a", "ls")),
	result("a", "files"),
	answer(2, thinking("now the test"), call("b", "npm test")),
	result("b", "1 failing", true),
	answer(3, thinking("so it is stale"), text("It is stale."), call("c", "rm cache")),
	result("c", "gone"),
];
const read = (last: string) => {
	const reader = runReader(last);
	ENTRIES.toReversed().some(reader.take);
	return reader.quoted();
};

it("quotes the steps between two texts, with what failed and what was said before", () => {
	const run = read("t:3") ?? "";
	assert.match(run, /I'll look\.<\/said-before>\n\[bash\].*ls.*\n-> files\n\[thought\] now the test\n/);
	assert.match(run, /npm test.*\nfailed: 1 failing\n\[thought\] so it is stale$/);
	assert.doesNotMatch(run, /first of all|rm cache|It is stale/);
	assert.match(read("c") ?? "", /It is stale\.<\/said-before>\n\[bash\].*rm cache.*\n-> gone$/);
	assert.match(read("t:1") ?? "", /^\[thought\] first of all$/);
	assert.equal(read("nowhere"), undefined);
});

it("at Answers only, quotes the whole turn with its notes, from its start or after the run before", () => {
	const whole = (last: string, after?: string) => {
		const reader = runReader(last, true, after);
		[answer(0, text("Done before.")), ...ENTRIES].toReversed().some(reader.take);
		return reader.quoted() ?? "";
	};
	const turn = whole("c");
	assert.match(turn, /^\[thought\] first of all\n\[said\] I'll look\.\n\[bash\].*ls/);
	assert.match(turn, /\[said\] It is stale\.\n\[bash\].*rm cache.*\n-> gone$/);
	assert.doesNotMatch(turn, /Done before/);
	const rest = whole("c", "b");
	assert.match(rest, /^\[thought\] so it is stale\n\[said\] It is stale\./);
	assert.doesNotMatch(rest, /npm test|first of all/);
});

it("reads a line for each run, and none where the model talks instead", () => {
	assert.deepEqual(linesIn('1: Listed the files.\n3) "Cleared the stale cache"\n9: x', 3), [
		"Listed the files",
		"",
		"Cleared the stale cache",
	]);
	assert.deepEqual(linesIn("I can't do that.", 1), [""]);
});
