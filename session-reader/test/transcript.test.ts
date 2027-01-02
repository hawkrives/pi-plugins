// What of another session's entries an agent is given: a pure function of Durable's entries.

import assert from "node:assert/strict";
import { test } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { ARGS_MAX, shown, TEXT_MAX } from "../transcript.ts";

const entry = (id: number, kind: string, message: object | undefined, data?: object) =>
	({ id, kind, ...(message === undefined ? {} : { model: [message] }), data }) as never;

const text = (value: string) => ({ type: "text", text: value });

test("an input is shown with who sent it", () => {
	assert.deepEqual(
		shown(
			entry(
				1,
				INPUT_ENTRY,
				{ role: "user", timestamp: 10, content: [text("<sender>…</sender>"), text("Fix it")] },
				{ author: { kind: "person", person: "p", name: "Ann" } },
			),
		),
		[{ entry: 1, at: 10, from: "person", name: "Ann", text: "Fix it" }],
	);
});

test("an answer is shown with the tools it calls, and never its thinking", () => {
	assert.deepEqual(
		shown(
			entry(2, "pi.assistant", {
				role: "assistant",
				timestamp: 20,
				content: [
					{ type: "thinking", thinking: "secret plan" },
					text("Looking."),
					{ type: "toolCall", id: "1", name: "bash", arguments: { command: "ls" } },
				],
			}),
		),
		[
			{ entry: 2, at: 20, from: "assistant", name: "", text: "Looking." },
			{ entry: 2, at: 20, from: "call", name: "bash", text: '{"command":"ls"}' },
		],
	);
});

test("a tool's result says whether it failed", () => {
	const result = (isError: boolean) =>
		shown(
			entry(3, "pi.tool-result", {
				role: "toolResult",
				timestamp: 30,
				toolName: "bash",
				isError,
				content: [text("a\nb")],
			}),
		);
	assert.deepEqual(result(false), [{ entry: 3, at: 30, from: "result", name: "bash", text: "a\nb" }]);
	assert.deepEqual(result(true), [{ entry: 3, at: 30, from: "failed", name: "bash", text: "a\nb" }]);
});

test("long words are cut, keeping their start and end", () => {
	const [said] = shown(
		entry(4, "pi.assistant", {
			role: "assistant",
			timestamp: 1,
			content: [text(`start${"x".repeat(TEXT_MAX)}end`)],
		}),
	);
	assert.match(said!.text, /^startx+\n\[… \d+ characters left out …\]\nx+end$/);
	assert.ok(said!.text.length < TEXT_MAX + 100);
	const [call] = shown(
		entry(5, "pi.assistant", {
			role: "assistant",
			timestamp: 1,
			content: [{ type: "toolCall", id: "1", name: "write", arguments: { content: "y".repeat(TEXT_MAX) } }],
		}),
	);
	assert.ok(call!.text.length < ARGS_MAX + 100);
});

test("an entry with nothing said is left out", () => {
	assert.deepEqual(shown(entry(6, "pi.things.request", undefined, { request: "r" })), []);
	assert.deepEqual(
		shown(
			entry(7, "pi.assistant", { role: "assistant", timestamp: 1, content: [{ type: "thinking", thinking: "t" }] }),
		),
		[],
	);
});
