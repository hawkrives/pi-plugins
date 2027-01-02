// A file's hunks as rows.

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHunks } from "../diff.ts";
import { recorded } from "./recorded.ts";

test("each line has its numbers, and each side its own text", () => {
	const { rows, before, after } = parseHunks(
		"@@ -5,3 +7,3 @@ fn main\n one\n-two\n+2\n three\n\\ No newline at end of file\n",
	);
	assert.deepEqual(rows, [
		{ kind: "hunk", text: "@@ -5,3 +7,3 @@ fn main" },
		{ kind: "same", text: "one", old: 5, new: 7, oldIndex: 0, newIndex: 0 },
		{ kind: "removed", text: "two", old: 6, oldIndex: 1 },
		{ kind: "added", text: "2", new: 8, newIndex: 1 },
		{ kind: "same", text: "three", old: 7, new: 9, oldIndex: 2, newIndex: 2 },
	]);
	assert.deepEqual(
		[before, after],
		[
			["one", "two", "three"],
			["one", "2", "three"],
		],
	);
});

test("a real one reads whole", () => {
	for (const file of recorded.githubPullFiles()) {
		const { rows } = parseHunks(file.patch);
		assert.equal(rows.filter((row) => row.kind === "added").length, file.additions);
		assert.equal(rows.filter((row) => row.kind === "removed").length, file.deletions);
	}
});

test("a removed line that starts with dashes is a line", () => {
	assert.deepEqual(parseHunks("@@ -1 +0,0 @@\n--- a\n").rows[1], {
		kind: "removed",
		text: "-- a",
		old: 1,
		oldIndex: 0,
	});
});
