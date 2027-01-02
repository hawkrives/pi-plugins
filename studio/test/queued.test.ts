// A message for later while the agent works, all of it Pi's own: queued by Send's menu, and waiting in the chat with Edit
// and Cancel. Nothing of Studio's is in the way, nor its small message box on a phone. In a file of its own, as a page
// behind another doesn't answer a finger. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; STUDIO_SHOTS=<folder>
// keeps pictures.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { chat } from "./chat-foot-world.ts";

const TEXT = "[data-main-foot] [data-message]";
const SEND = "[data-main-foot] [data-composer-send]:not([data-disabled], :disabled)";
const QUEUE = '[data-composer-send-as="followUp"]';
const there = (selector: string) => `(document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true)`;
/** The messages that wait, as a person finds them: on the screen, with nothing over their two buttons. */
const WAITING = `[...document.querySelectorAll("[data-transcript-user]")].filter((each) => {
	const buttons = [...each.querySelectorAll("[data-transcript-action]")];
	return buttons.length === 2 && buttons.every((button) => {
		const { left, top, width, height } = button.getBoundingClientRect();
		return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
	});
}).map((each) => each.querySelector("p").textContent)`;
const field = `document.querySelector(${JSON.stringify(TEXT)}).textContent.replace(/\\u200b|\\ufeff/g, "").trim()`;

for (const viewport of [PHONE, DESKTOP])
	it(
		`queues by Pi's own menu on a ${viewport.phone ? "phone" : "desktop"}, and has what waits in the chat`,
		{ skip: BROWSER_SKIP, timeout: 45_000 },
		async (t) => {
			const { browser, close } = await chat({ viewport, signal: t.signal });
			const shoot = async (name: string) => {
				const folder = process.env.STUDIO_SHOTS;
				if (folder === undefined) return;
				await new Promise((next) => setTimeout(next, 500));
				await browser.screenshot(join(folder, `queued-${viewport.phone ? "phone" : "desktop"}-${name}.png`));
			};
			const waits = (...words: string[]) =>
				browser.wait(`JSON.stringify(${WAITING}) === ${JSON.stringify(JSON.stringify(words))}`);
			const write = async (words: string) => {
				if (await browser.evaluate(there('[data-studio-chat="rest"] [data-studio-write]')))
					await browser.click("[data-studio-write]");
				await browser.type(TEXT, words);
				await browser.wait(there(SEND));
			};
			/** A long press, or the right button. */
			const menu = async () => {
				const { x, y, width, height } = await browser.box(SEND);
				const at = { x: x + width / 2, y: y + height / 2 };
				if (viewport.phone) {
					await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
					await browser.wait(there(QUEUE));
					await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				} else
					for (const type of ["mousePressed", "mouseReleased"])
						await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "right", clickCount: 1 });
				await browser.wait(there(QUEUE));
			};
			try {
				await browser.click("[data-tung-reply]");
				await browser.wait(there("[data-composer-stop]"));

				// The box as it opens out of the pill, held at once.
				await write("Tell me on Telegram too");
				await menu();
				await shoot("menu");
				assert.equal(
					await browser.evaluate(field),
					"Tell me on Telegram too",
					"the long press itself sends nothing",
				);
				await browser.click(QUEUE);
				await waits("Tell me on Telegram too");
				await browser.wait(`${field} === ""`);
				await shoot("waits");

				if (viewport.phone) {
					await write("Then look at the log");
					await menu();
					await browser.click(QUEUE);
				} else {
					await write("Then look at the log");
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(TEXT)}).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true }))`,
					);
				}
				await waits("Tell me on Telegram too", "Then look at the log");
				await shoot("two");

				// A tap on Send goes into the work under way, and waits for its next step beside them.
				await write("Use two hours");
				await browser.click(SEND);
				await browser.wait(`document.querySelector("[data-transcript]").innerText.includes("Queued (steer)")`);
				await shoot("steer");

				const act = (key: string, words: string) =>
					browser.evaluate(
						`[...document.querySelectorAll("[data-transcript-user]")].find((each) => each.textContent.includes(${JSON.stringify(words)})).querySelector('[data-transcript-action="${key}"]').click()`,
					);
				await act("edit", "Then look at the log");
				await browser.wait(`${field} === "Then look at the log" && ${there(SEND)}`);
				await shoot("edit");
				await act("cancel", "Tell me on Telegram too");
				await browser.wait(`${WAITING}.length <= 1 && ${field}.includes("Tell me on Telegram too")`);
				await shoot("cancel");
				assert.deepEqual(browser.errors, []);
			} finally {
				await close();
			}
		},
	);
