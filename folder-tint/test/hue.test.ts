import assert from "node:assert/strict";
import { test } from "node:test";
import { hueOf, huesOf } from "../hue.ts";

/** How far apart two hues are, in degrees. */
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

test("no folder has no hue", () => {
	assert.equal(hueOf([]), undefined);
});

test("one folder always has the same hue", () => {
	const hue = hueOf(["pi-plugins"])!;
	assert.ok(hue >= 0 && hue < 360);
	assert.equal(hueOf(["pi-plugins"]), hue);
});

test("folders are spread over the whole wheel, also those whose names are nearly alike", () => {
	const twelfths = new Set(Array.from({ length: 200 }, (_, n) => Math.floor(hueOf([`repo-${n}`])! / 30)));
	assert.equal(twelfths.size, 12);
});

test("two folders mix to the hue halfway between theirs", () => {
	for (let n = 0; n < 50; n++) {
		const [a, b] = [`left-${n}`, `right-${n}`];
		const mixed = hueOf([a, b])!;
		const [toA, toB] = [apart(mixed, hueOf([a])!), apart(mixed, hueOf([b])!)];
		assert.ok(Math.abs(toA - toB) < 0.001, `${a} and ${b}: ${toA} and ${toB} away`);
		assert.ok(toA <= 90.001);
	}
});

test("the folders' own hues go round the wheel in the rainbow's order, the widest gap left out", () => {
	for (let n = 0; n < 50; n++) {
		const names = Array.from({ length: 2 + (n % 5) }, (_, at) => `repo-${n}-${at}`);
		const hues = huesOf(names);
		assert.deepEqual(
			[...hues].sort((a, b) => a - b),
			names.flatMap((name) => huesOf([name])).sort((a, b) => a - b),
			"each folder's own hue is there",
		);
		const steps = hues.map((hue, at) => (hue - hues.at(at - 1)! + 360) % 360);
		const [gap, ...within] = steps as [number, ...number[]];
		assert.ok(Math.abs(steps.reduce((sum, step) => sum + step, 0) - 360) < 0.001, "once round the wheel");
		assert.ok(
			within.every((step) => step <= gap),
			`${hues}: the widest gap is between the last and the first`,
		);
		assert.deepEqual(huesOf([...names].reverse()), hues);
	}
});

test("neither the order nor a name said twice changes the mix", () => {
	const hue = hueOf(["api", "web", "docs"]);
	assert.equal(hueOf(["docs", "api", "web"]), hue);
	assert.equal(hueOf(["web", "docs", "web", "api"]), hue);
	assert.notEqual(hueOf(["api", "web"]), hue);
});
