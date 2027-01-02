// Every icon Pi and our plugins draw has its thin one (`thin.mjs`). Reads files alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import { DRAWINGS } from "../thin-drawings.ts";
import { iconsUsed } from "./icons-used.ts";

/** Google has none by this name any more, so it stays as Pi has it. */
const NONE: readonly string[] = [];

it("has a thin one of every icon that is used", async () => {
	const { used, start } = await iconsUsed();
	const thin = new Set(DRAWINGS.map(([begins]) => begins));
	assert.ok(used.size > 80, `${used.size} icons`);
	assert.deepEqual(
		[...used].filter(([name, drawing]) => !NONE.includes(name) && !thin.has(start(drawing))).map(([name]) => name),
		[],
		"run thin.mjs again",
	);
});
