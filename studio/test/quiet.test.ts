// Which quiet lines of a chat take no room and which are one: the rules alone, and what they lean on in Pi. How it looks on
// a page is in quiet-chat.test.ts and quiet-away.test.ts.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { DetailLevel } from "../detail.ts";
import { awayOf, type RowSeen, runsOf } from "../quiet-rules.ts";

const LETTERS: Readonly<Record<string, Omit<RowSeen, "key">>> = {
	/** A quiet line, one that is read, one somebody came to by a link. */
	L: { line: true },
	O: { line: true, open: true },
	V: { line: true, visited: true },
	/** An answer that is a tick alone. */
	T: { tick: true },
	/** Nothing to see. */
	n: { empty: true },
};
/** Rows by a letter each; any other letter is something else that is there. */
const rows = (letters: string): RowSeen[] =>
	[...letters].map((letter, at) => ({ key: String(at), ...LETTERS[letter] }));
const runs = (letters: string, ...shown: string[]) =>
	runsOf(rows(letters), new Set(shown)).map((run) => [run.from, run.to, run.count, run.shown]);
/** The rows as they are to see: those that take no room are dots. */
const seen = (letters: string, { quiet = true, begins = false } = {}) => {
	const away = awayOf(rows(letters), { quiet, begins });
	return [...letters].map((letter, at) => (away.has(at) ? "." : letter)).join("");
};

it("makes one line of two and more in a row, and of no single one", () => {
	assert.deepEqual(runs("xLxLLxLLL"), [
		[3, 4, 2, false],
		[6, 8, 3, false],
	]);
	assert.deepEqual(runs(""), []);
	assert.deepEqual(runs("LxL"), []);
});

it("takes the room of an answer that is a tick alone", () => {
	assert.equal(seen("xLTx"), "x..x");
	assert.equal(seen("xTx", { quiet: false }), "xTx");
});

it("looks through rows there is nothing to see of", () => {
	assert.deepEqual(runs("LnnLnx"), [[0, 3, 2, false]]);
});

it("folds nothing over one that is read", () => {
	assert.deepEqual(runs("OL"), []);
	assert.deepEqual(runs("OLL"), [[1, 2, 2, false]]);
	assert.deepEqual(runs("LLOLL"), [
		[0, 1, 2, false],
		[3, 4, 2, false],
	]);
});

it("keeps a run unfolded as more come to it, also with one read in it", () => {
	assert.deepEqual(runs("LLL", "0"), [[0, 2, 3, true]]);
	assert.deepEqual(runs("LOL", "2"), [[0, 2, 3, true]]);
});

it("takes the room of quiet lines, and of none where nothing else is there", () => {
	assert.equal(seen("LxLOx"), ".x..x");
	assert.equal(seen("nLL"), "nLL");
	assert.equal(seen("LxLOx", { quiet: false }), "LxLOx");
});

it("leaves what a session was begun with at its top, and what somebody came to", () => {
	assert.equal(seen("nLxxL", { begins: true }), "nLxx.");
	assert.equal(seen("nLxxL"), "n.xx.");
	assert.equal(seen("xLVLx"), "x.V.x");
});

const pis = (path: string) =>
	readFile(
		new URL(`../../../node_modules/@earendil-works/pi-roam/plugins/transcript/${path}`, import.meta.url),
		"utf8",
	);

it("reads the Detail level as Pi's transcript declares it", async () => {
	const declared = /preference<Detail>\("detail", (\{[\s\S]*?\})\);/
		.exec(await pis("detail.ts"))?.[1]
		?.replace(/\s+/g, " ");
	assert.equal(declared, "{ version: 1, schema: oneOf(1, 2, 3, 4), default: 2, }");
	assert.equal(DetailLevel.name, "pi.transcript.detail");
});
