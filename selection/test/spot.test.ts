// Where the menu stands by touch: clear of the phone's own menu over the selection, and of the handle under its end.
import assert from "node:assert/strict";
import { it } from "node:test";
import { linesOf, spotFor } from "../selected.ts";

const WINDOW = { left: 0, top: 60, right: 390, bottom: 660 };
const SIZE = { width: 286, height: 50 };
const line = (top: number, left = 12) => ({ left, top, right: 300, bottom: top + 18 });
const byTouch = (...lines: ReturnType<typeof line>[]) => spotFor(lines, WINDOW, SIZE, true);

it("stands under the selection, else over the phone's own menu", () => {
	assert.deepEqual(byTouch(line(300)), { x: 12, y: 346 });
	assert.deepEqual(byTouch(line(620)), { x: 12, y: 510 });
	assert.equal(byTouch(line(40)), undefined);
});

it("leaves the end of a long selection to its handle", () => {
	assert.deepEqual(byTouch(line(70), line(610)), { x: 12, y: 552 });
	assert.deepEqual(byTouch(line(70), line(655)), { x: 12, y: 597 });
});

it("begins where the line does, however many pieces it is in", () => {
	const pieces = [line(100, 36), line(100, 120), line(126, 160), line(126, 36)].map((each) => ({
		...each,
		width: 50,
		height: 18,
	}));
	const range = { getClientRects: () => pieces } as unknown as Range;
	assert.deepEqual(
		linesOf(range).map(({ left, top }) => [left, top]),
		[
			[36, 100],
			[36, 126],
		],
	);
});
