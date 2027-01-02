// A chat on a phone goes up and down alone: no entry of any kind is wider than the screen, what is wide scrolls in itself,
// and a finger can't pull the list aside, whatever some plugin draws in it. Skipped without PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openThread, THREAD, WIDE } from "./thread.ts";

const LIST = `document.querySelector("[data-transcript-scroller]")`;
/** What reaches past the list's right edge without a part around it that scrolls or cuts it. */
const PAST = `(() => {
	const list = ${LIST};
	const edge = list.getBoundingClientRect().right;
	return [...list.querySelectorAll("[data-row-key] *")]
		.filter((one) => {
			const box = one.getBoundingClientRect();
			if (box.width === 0 || box.right <= edge + 0.5) return false;
			for (let at = one.parentElement; at !== list.firstElementChild; at = at.parentElement)
				if (getComputedStyle(at).overflowX !== "visible") return false;
			return true;
		})
		.map((one) => one.closest("[data-row-key]").textContent.slice(0, 40) + ": " + one.outerHTML.slice(0, 160));
})()`;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("can't be pulled aside on a phone, whatever is in it", { skip: BROWSER_SKIP, timeout: 60_000 }, async (t) => {
	const { browser, open, detail, close } = await openThread({
		viewport: PHONE,
		signal: t.signal,
		steps: [...THREAD, ...WIDE],
	});
	/** How far a finger drags the list to the left, from the middle of the screen. */
	const pulled = async () => {
		const x = await browser.evaluate<number>("innerWidth - 40");
		const point = (dx: number) => [{ x: x - dx, y: 300 }];
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
		for (let dx = 20; dx <= 220; dx += 20)
			await browser.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(dx) });
		const aside = await browser.evaluate<number>(`${LIST}.scrollLeft`);
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		return aside;
	};
	try {
		await open();
		await browser.wait(`${LIST}?.textContent.includes("yearly price")`);
		for (const level of [2, 3] as const) {
			await detail(level);
			for (const width of [320, 390, 420]) {
				await browser.size({ ...PHONE, width });
				await browser.evaluate(`${LIST}.scrollTop = 1`);
				await browser.wait(`${LIST}?.textContent.includes("The checkout should be ready")`);
				await pause(300);
				assert.deepEqual(await browser.evaluate(PAST), [], `at ${width}, level ${level}`);
				assert.equal(await browser.evaluate(`${LIST}.scrollWidth - ${LIST}.clientWidth`), 0, `at ${width}`);
			}
		}
		// Something nobody thought of, in the row's flow and placed by itself.
		await browser.evaluate(`(() => {
			const row = ${LIST}.querySelector("[data-transcript-answer]").closest("[data-row-key]");
			for (const position of ["static", "absolute"]) {
				const wide = document.createElement("div");
				wide.style.cssText = "width: 900px; height: 20px; position: " + position;
				row.append(wide);
			}
			row.removeAttribute("data-seen");
		})()`);
		await pause(200);
		assert.equal(await browser.evaluate(`${LIST}.scrollWidth - ${LIST}.clientWidth`), 0);
		assert.equal(await pulled(), 0);
		await browser.evaluate(`${LIST}.scrollLeft = 200`);
		assert.equal(await browser.evaluate(`${LIST}.scrollLeft`), 0);
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});
