// The field on its way from a start to its conversation is only looked at: what is pressed or written meanwhile is the
// conversation's own field's, also where that isn't seen yet. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { StudioHome } from "../plugin.ts";
import { app, FIELD, open, sized } from "./pi.ts";

import { together } from "./together.ts";

const { it, run } = together("The field on its way, used", 2);

const MOVING = "[data-studio-field]";
const REAL = "[data-main-foot] [data-message]";
const SEND = "[data-main-foot] [data-composer-send]:not([data-disabled], :disabled)";

for (const viewport of [DESKTOP, PHONE])
	it(`takes a press and words at once on ${sized(viewport)}`, { skip: BROWSER_SKIP }, async () => {
		const { page } = await open(viewport);
		const { browser } = page;
		/** Begins a session at Home, and holds the field still on its way there, `part` of it behind it. */
		const hold = async (part: number) => {
			await browser.click(app(StudioHome));
			await browser.wait(`document.querySelector("[data-coding-start-composer] h2") !== null`);
			await new Promise((done) => setTimeout(done, 900));
			await browser.type(FIELD, `Begun, held at ${part}`);
			await browser.evaluate(`(() => {
				window.held = false;
				(function look() {
					const moving = document.querySelector("${MOVING}")?.getAnimations()[0];
					if (moving === undefined || document.querySelector("${REAL}") === null) return requestAnimationFrame(look);
					const { delay, duration } = moving.effect.getTiming();
					moving.pause();
					moving.currentTime = delay + duration * ${part};
					window.held = true;
				})();
			})()`);
			await browser.click("[data-composer-send]:not([data-disabled], :disabled)");
			await browser.wait("window.held");
		};
		const press = async (selector: string) => {
			const { x, y, width, height } = await browser.box(selector);
			const at = { x: x + width / 2, y: y + height / 2 };
			if (viewport.phone) {
				await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
				await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			} else
				for (const type of ["mousePressed", "mouseReleased"])
					await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
		};
		const writeAndSend = async (text: string) => {
			await browser.wait(`document.querySelector("${REAL}").contains(document.activeElement)`);
			await browser.call("Input.insertText", { text });
			await browser.wait(`document.querySelector("${REAL}").textContent === ${JSON.stringify(text)}`);
			await browser.wait(`document.querySelector("${SEND}") !== null`);
			await press(SEND);
			await browser.wait(
				`document.querySelector("${REAL}").textContent === "" && document.querySelector("[data-transcript]").textContent.includes(${JSON.stringify(text)})`,
			);
			assert.equal(await browser.evaluate(`document.querySelectorAll("${MOVING}, [data-studio-away]").length`), 0);
		};
		try {
			// Pressed where it is seen, half way down.
			await hold(0.3);
			await press(MOVING);
			await writeAndSend("Said to the one that moves");
			// Pressed where it goes to, with the one that moves already over it.
			await hold(0.99);
			await press(REAL);
			await writeAndSend("Said to the one under it");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

run();
