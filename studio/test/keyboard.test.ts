// A phone's keyboard as an iPhone has it: the page keeps its height and what is seen of it gets shorter. No browser here
// has one, so the page is told of it as Safari does. Android's, which makes the page itself shorter, too.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { FIELD, open, write } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("A phone's keyboard", 3);

/** What an iPhone's keyboard takes with its own bar, and what Safari's bar does. */
const KEYBOARD = 380;
const SAFARI = 60;
/** `covers` of the page is hidden, `pushed` of it is up out of sight. */
const seen = (covers: number, pushed = covers) => `(() => {
	Object.defineProperties(visualViewport, {
		height: { configurable: true, get: () => innerHeight - ${covers} },
		offsetTop: { configurable: true, get: () => ${pushed} },
	});
	visualViewport.dispatchEvent(new Event("resize"));
})()`;
const BAR = `(document.querySelector("[data-studio-dock]")?.getBoundingClientRect().height ?? 0)`;
const UNDER = `Math.round(innerHeight - document.querySelector('[class*="composer-module_inputGroup"]').getBoundingClientRect().bottom)`;
const SHARE = `getComputedStyle(document.querySelector("[data-coding-here]")).visibility`;

it("leaves only the field over an iPhone's keyboard, and comes back with it", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(PHONE);
	const { browser } = page;
	try {
		await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("merchant id")`);
		// The room an iPhone's own edge takes.
		await browser.evaluate(`document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px")`);
		await write(page);
		await browser.type(FIELD, "The shop's");
		await browser.wait(`${BAR} === 80`);
		const under = await browser.evaluate<number>(UNDER);
		const shot = async (name: string) => {
			if (process.env.STUDIO_SHOTS !== undefined)
				await browser.screenshot(`${process.env.STUDIO_SHOTS}/keyboard-${name}.png`);
		};

		// Safari's own bar comes and goes: no keyboard. Nor is an outer one, which leaves a phone's its bar alone.
		await browser.evaluate(seen(SAFARI));
		assert.equal(await browser.evaluate(BAR), 80);

		// The field goes down as the bar does, never past its place nor back.
		await browser.evaluate(`(() => {
			window.stood = [];
			(function look() {
				stood.push(${UNDER});
				if (stood.length < 60) requestAnimationFrame(look);
			})();
		})()`);
		await browser.evaluate(seen(KEYBOARD));
		await browser.wait(`${BAR} === 0 && window.stood.length === 60`);
		const stood = await browser.evaluate<number[]>(`window.stood`);
		assert.deepEqual(
			stood,
			stood.toSorted((a, b) => b - a),
		);
		// On the keyboard, with no strip between: the composer's own 6.
		assert.equal(stood.at(-1), 6);
		assert.equal(await browser.evaluate(SHARE), "hidden");
		await shot("up");

		// Put down by its own button, which leaves the focus in the field, the bar is there again and the box as it was.
		await browser.evaluate(seen(0));
		await browser.wait(`${BAR} === 80 && ${UNDER} === ${under}`);
		assert.equal(await browser.evaluate(SHARE), "visible");
		assert.equal(await browser.evaluate(`document.querySelector('[data-studio-chat="open"]') !== null`), true);
		await shot("down");

		// Safari pushed the page up by less than all: the field, lower without the bar, is brought back in sight.
		await browser.evaluate(
			`Element.prototype.scrollIntoView = function () { window.brought = this.matches("[data-main-foot]"); }`,
		);
		await browser.click(FIELD);
		await browser.evaluate(seen(KEYBOARD, KEYBOARD - 40));
		await browser.wait(`window.brought === true`);

		// Any other field too: one in a sheet, with no composer in it.
		await browser.evaluate(seen(0));
		await browser.wait(`${BAR} === 80`);
		await browser.evaluate(`(() => {
			const field = document.createElement("input");
			document.body.append(field);
			field.focus();
		})()`);
		await browser.evaluate(seen(KEYBOARD));
		await browser.wait(`${BAR} === 0`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("makes way at once where the keyboard makes the page shorter", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(PHONE);
	const { browser } = page;
	try {
		await page.open(`/at/w/${made.quiet}?app=${CodingApp}`);
		await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
		await write(page);
		await browser.wait(`${BAR} > 0`);
		await browser.size({ ...PHONE, height: PHONE.height - 320 });
		await browser.wait(`document.documentElement.dataset.studioKeyboard === "beside"`);
		assert.equal(await browser.evaluate(BAR), 0);
		await browser.wait(`${UNDER} === 6`);
		await browser.size(PHONE);
		await browser.wait(`${BAR} > 0`);
		// Turned, a phone is as low as one with its keyboard up.
		await browser.size({ ...PHONE, width: PHONE.height, height: PHONE.width });
		await browser.wait(`innerWidth === ${PHONE.height}`);
		assert.equal(await browser.evaluate(`document.documentElement.dataset.studioKeyboard ?? null`), null);
		// Turned with an iPhone's keyboard up, all that is seen from then on is what is left.
		await browser.evaluate(seen(230));
		await browser.wait(`document.documentElement.dataset.studioKeyboard === "over"`);
		await browser.wait(`${SHARE} === "hidden"`);
		await browser.size(PHONE);
		await browser.wait(`${BAR} === 0 && innerHeight === ${PHONE.height}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("takes a low window with a mouse for no keyboard", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(DESKTOP);
	const { browser } = page;
	try {
		await browser.size({ width: 600, height: 800, phone: false });
		await browser.wait(`${BAR} > 0`);
		await browser.size({ width: 600, height: 420, phone: false });
		await browser.wait(`innerHeight === 420`);
		assert.equal(await browser.evaluate(`${BAR} > 0`), true);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

run();
