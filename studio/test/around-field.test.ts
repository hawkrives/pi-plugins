// The room around the message field: what stands under it answers a finger over 44 and says no more than it has to, lists
// that open over it have rows of that height, and a turned phone keeps the session's name. Skipped without
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { FIELD, open, showLine, write } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("Around the message field", 3);

/** How high `selector` answers a finger at its middle. */
const reach = (selector: string) => `(() => {
	const control = document.querySelector(${JSON.stringify(selector)});
	const box = control.getBoundingClientRect();
	const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
	let high = 0;
	for (let by = -24; by <= 24; by++) if (control.contains(document.elementFromPoint(x, y + by))) high++;
	return high;
})()`;

it("answers a finger under the field and in what opens over it", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(PHONE);
	const { browser } = page;
	try {
		await page.open(`/at/w/${made.quiet}?app=${CodingApp}`);
		const model = "[data-composer-footer] [data-providers-model-trigger]";
		await browser.wait(`document.querySelector("${model}") !== null`);
		await showLine(page);
		await browser.wait(`document.querySelector('[data-composer-footer] [data-figure="cost"]') !== null`);
		for (const each of [model, '[data-composer-footer] [data-figure="context"]', '[data-figure="cost"]'])
			assert.ok((await browser.evaluate<number>(reach(each))) >= 44, each);

		await browser.click(model);
		await browser.wait(`document.querySelector("[role=option]")?.getBoundingClientRect().height >= 44`);
		await browser.escape();
		await write(page);
		await browser.type(FIELD, "@");
		await browser.wait(
			`document.querySelector('[class*="suggestions-module_item"]')?.getBoundingClientRect().height >= 44`,
		);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("says of a session's figures no more on a desktop than on a phone", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(DESKTOP);
	const { browser } = page;
	const shown = (selector: string) =>
		`document.querySelector('[data-composer-figures] ${selector}')?.checkVisibility() === true`;
	try {
		await page.open(`/at/w/${made.asks}?app=${CodingApp}`);
		await browser.wait(shown('[data-figure="cost"]'));
		assert.equal(await browser.evaluate(shown('[data-figure="cache"]')), false);
		assert.equal(await browser.evaluate(shown('[data-figure="context"] [data-figure-value]')), false);
		// All of it is a press away.
		await browser.click('[data-composer-figures] [data-figure="context"]');
		await browser.wait(`document.querySelector('[data-figure-detail="context"]') !== null`);
		assert.match(
			await browser.evaluate(`document.querySelector('[data-figure-detail="context"]').innerText`),
			/Cache hit rate/,
		);

		// An answer has its room from its first word: nothing goes up as it is done.
		await browser.evaluate(`(() => {
			window.stood = [];
			(function look() {
				const said = [...document.querySelectorAll("[data-transcript-user='own']")].findLast((each) => each.innerText.includes("And now?"));
				if (said && document.querySelector("[data-row-key]:last-child [data-transcript-answer]")) stood.push(Math.round(said.getBoundingClientRect().top));
				requestAnimationFrame(look);
			})();
		})()`);
		await browser.escape();
		await browser.type(FIELD, "And now?");
		await browser.click("[data-composer-send]");
		await browser.wait(`document.querySelector("[data-row-key]:last-child [data-transcript-answer-foot]") !== null`);
		await new Promise((next) => setTimeout(next, 300));
		const stood = await browser.evaluate<number[]>("window.stood.slice(-20)");
		assert.equal(new Set(stood).size, 1, stood.join(", "));
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("keeps the session's name to read on a phone's side", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(DESKTOP);
	const { browser } = page;
	try {
		await page.open(`/at/w/${made.quiet}?app=${CodingApp}`);
		await browser.wait(`document.querySelector("[data-studio-needs]") !== null`);
		await browser.size({ width: 780, height: 400, phone: false });
		await browser.wait(`document.querySelector("[data-studio-apps]") !== null`);
		await browser.wait(`document.querySelector("[data-studio-title]").getBoundingClientRect().width >= 80`);
	} finally {
		await page.close(context);
	}
});

run();
