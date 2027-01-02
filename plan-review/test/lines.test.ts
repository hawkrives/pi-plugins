// The parts of a plan a person comments on, what a revision changed, and where a note goes then.

import assert from "node:assert/strict";
import { test } from "node:test";
import { MarkdownBlocks } from "@earendil-works/elanor-markdown/core";
import { changesIn, diff, linesSelected, moved, type Piece, piecesOf } from "../lines.ts";

const pieces = (text: string): Piece[] => {
	const { settled, open } = new MarkdownBlocks().update(text);
	return piecesOf(text, [...settled, ...open]);
};
const shown = (text: string) => pieces(text).map(({ first, last, block }) => [first, last, block.source.trimEnd()]);

test("a paragraph, a heading, a diagram and a table are parts, and so is each item of a list", () => {
	const text = [
		"# Plan",
		"",
		"Why it",
		"matters.",
		"",
		"1. First",
		"   - nested",
		"2. Second",
		"",
		"```mermaid",
		"graph TD",
		"  A --> B",
		"```",
		"",
		"| a | b |",
		"|---|---|",
		"| 1 | 2 |",
		"",
	].join("\n");
	assert.deepEqual(shown(text), [
		[1, 1, "# Plan"],
		[3, 4, "Why it\nmatters."],
		[6, 7, "1. First\n   - nested"],
		[8, 8, "2. Second"],
		[10, 13, "```mermaid\ngraph TD\n  A --> B\n```"],
		[15, 17, "| a | b |\n|---|---|\n| 1 | 2 |"],
	]);
});

test("what looks like an item in a list's code or in a nested list stays in its item", () => {
	assert.deepEqual(shown("- Run\n\n  ```sh\n  - not an item\n  ```\n- Next\n\n  More.\n"), [
		[1, 5, "- Run\n\n  ```sh\n  - not an item\n  ```"],
		[6, 8, "- Next\n\n  More."],
	]);
});

test("an empty plan has no parts", () => assert.deepEqual(shown("\n\n"), []));

const marks = (before: string, after: string) => {
	const { changed, gone } = changesIn(pieces(after), diff(before, after));
	return {
		changed: [...changed].map(([at, { fresh, lines }]) => [
			at,
			fresh ? "new" : "changed",
			lines.map(({ kind, text }) => `${kind === "added" ? "+" : "-"}${text}`),
		]),
		gone: [...gone],
	};
};

test("nothing changed: nothing is marked", () => {
	assert.deepEqual(marks("# A\n\nB\n", "# A\n\nB\n"), { changed: [], gone: [] });
});

test("an item that changed next to a new one is told apart from it", () => {
	const before = "# A\n\n- Write the tests first\n- Ship it\n";
	const after = "# A\n\n- Ask the team\n- Write all the tests first\n- Ship it\n";
	assert.deepEqual(marks(before, after), {
		changed: [
			[1, "new", ["+- Ask the team"]],
			[2, "changed", ["-- Write the tests first", "+- Write all the tests first"]],
		],
		gone: [],
	});
});

test("what was taken out shows where it stood, also at the end", () => {
	assert.deepEqual(marks("A one.\n\nB two.\n\nC three.\n", "A one.\n\nC three.\n"), {
		changed: [],
		gone: [[1, ["B two."]]],
	});
	assert.deepEqual(marks("A one.\n\nB two.\n", "A one.\n"), { changed: [], gone: [[1, ["B two."]]] });
});

test("a line taken out of the middle of a diagram changes the diagram", () => {
	const before = "```mermaid\ngraph TD\n  A --> B\n  B --> C\n```\n";
	assert.deepEqual(marks(before, before.replace("  A --> B\n", "")), {
		changed: [[0, "changed", ["-  A --> B"]]],
		gone: [],
	});
});

test("a plan rewritten whole, and a very long one, are still compared", () => {
	assert.deepEqual(marks("Old words.\n", "Other text.\n"), {
		changed: [[0, "new", ["+Other text."]]],
		gone: [[0, ["Old words."]]],
	});
	const long = (word: string) => Array.from({ length: 6000 }, (_, at) => `${word} ${at}`).join("\n");
	assert.equal(diff(long("a"), long("b")).length, 12_000);
});

test("a note follows its lines, and stays behind when they changed", () => {
	const before = "# A\n\nOne.\n\nTwo\nlines.\n";
	const ops = diff(before, "# A\n\nNew.\n\nOne.\n\nTwo\nlines, changed.\n");
	assert.deepEqual(moved(ops, 3, 3), { start: 5, end: 5 });
	assert.equal(moved(ops, 5, 6), undefined);
	// Its first line and its last are there, but something new stands between them.
	assert.equal(moved(diff("a\nb\n", "a\nx\nb\n"), 1, 2), undefined);
});

test("selected words are found on their lines, past markup, numbers and links", () => {
	const source = ["1. **Rotate** the [token](https://example.com/rotate)", "2. Store the `hash`", "3. Rotate again"];
	assert.deepEqual(linesSelected(source, "Rotate the token", ""), { from: 0, to: 0 });
	assert.deepEqual(linesSelected(source, "token\nStore the hash", "Rotate the "), { from: 0, to: 1 });
	// The second of two: as many come before it as the reader sees.
	assert.deepEqual(linesSelected(source, "Rotate", "Rotate the token Store the hash "), { from: 2, to: 2 });
	assert.equal(linesSelected(source, "not there", ""), undefined);
	assert.equal(linesSelected(source, "…", ""), undefined);
});

test("a step that only got another number didn't change, and a note goes along with it", () => {
	const before = "1. Write it\n2. Test it\n3. Ship it\n";
	const after = "1. Write it\n2. Ask the team\n3. Test it\n4. Ship it\n";
	assert.deepEqual(marks(before, after), { changed: [[1, "new", ["+2. Ask the team"]]], gone: [] });
	assert.deepEqual(moved(diff(before, after), 2, 3), { start: 3, end: 4 });
	// A number that is no item's mark still counts.
	assert.equal(marks("Wait 3 days.\n", "Wait 4 days.\n").changed.length, 1);
});
