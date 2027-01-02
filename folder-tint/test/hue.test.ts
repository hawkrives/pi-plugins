import assert from "node:assert/strict";
import { test } from "node:test";
import { hueOf } from "../hue.ts";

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

test("neither the order nor a name said twice changes the mix", () => {
	const hue = hueOf(["api", "web", "docs"]);
	assert.equal(hueOf(["docs", "api", "web"]), hue);
	assert.equal(hueOf(["web", "docs", "web", "api"]), hue);
	assert.notEqual(hueOf(["api", "web"]), hue);
});
