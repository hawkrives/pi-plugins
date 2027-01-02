// What stands under an answer comes at a finger's press on its words, and goes at the next. Skipped without
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; STUDIO_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { chat } from "./chat-foot-world.ts";

const ANSWER = `[...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1)`;
const there = `${ANSWER}.querySelector("[data-transcript-answer-foot]").getBoundingClientRect().height > 1`;

it("shows what stands under an answer at a finger's press", { skip: BROWSER_SKIP }, async (t) => {
	const { browser, close } = await chat({ signal: t.signal });
	const shoot = async (name: string) => {
		const folder = process.env.STUDIO_SHOTS;
		if (folder !== undefined) await browser.screenshot(join(folder, `answer-foot-${name}.png`));
	};
	const tap = async (on = "li:last-child") => {
		const at = await browser.evaluate<{ x: number; y: number }>(
			`(() => { const { left, top } = ${ANSWER}.querySelector(${JSON.stringify(on)}).getBoundingClientRect(); return { x: left + 20, y: top + 10 }; })()`,
		);
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	};
	try {
		assert.equal(await browser.evaluate(there), false);
		await shoot("rest");
		await tap();
		await browser.wait(there);
		await shoot("asked");
		await tap();
		await browser.wait(`!(${there})`);

		// What has a press of its own takes the focus, and leaves the rest as it is. Nothing is put in for it: an answer
		// that grows is no longer at the chat's end, and moves from under the finger.
		const own = "li:last-child strong";
		await browser.evaluate(`${ANSWER}.querySelector("${own}").tabIndex = 0`);
		await tap(own);
		await browser.wait(`document.activeElement === ${ANSWER}.querySelector("${own}")`);
		assert.equal(await browser.evaluate(there), false);
		await browser.evaluate("document.activeElement.blur()");

		// An iPhone tells of a press on plain words only under this cursor, which Chrome doesn't mind.
		const others = `[${ANSWER}, ...${ANSWER}.querySelectorAll("p, li, strong, code")].map((each) => getComputedStyle(each).cursor).filter((cursor) => cursor !== "pointer")`;
		assert.deepEqual(await browser.evaluate(others), []);
		// A link flashes under the finger, and Pi's buttons don't.
		await browser.evaluate(`${ANSWER}.querySelector("p").append(document.createElement("a"))`);
		const flash = (of: string) =>
			browser.evaluate<string>(`getComputedStyle(${ANSWER}.querySelector("${of}")).webkitTapHighlightColor`);
		assert.notEqual(await flash("p > a:last-child"), "rgba(0, 0, 0, 0)");
		assert.equal(await flash("[data-transcript-answer-foot] button"), "rgba(0, 0, 0, 0)");
		// Nor does every phone say "touch" of a click.
		await browser.evaluate(
			`${ANSWER}.querySelector("p").dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "mouse" }))`,
		);
		await browser.wait(there);
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});
