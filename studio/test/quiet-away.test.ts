// A chat as Pi's Detail level has it by itself: what people wrote and the answers. What agents and plugins say to each
// other takes no room, what needs the person is there, and Copy and Quote come when they are asked for. A desktop and a
// phone, one test each. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; QUIET_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { openThread, THREAD } from "./thread.ts";

/** Before 1.12 Pi's list took a layout's own move for the reader's as a chat opened, and stayed above its end. */
const OPENS_AT_END = (() => {
	const about = findPackageJSON("@earendil-works/pi-roam/v1", import.meta.url) ?? "";
	const { version } = JSON.parse(readFileSync(about, "utf8")) as { version: string };
	const [major = 0, minor = 0] = version.split(".").map(Number);
	return major > 1 || minor >= 12;
})();

const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The rows that take no room. */
const AWAY = "[data-studio-no-room]";
/** What is there to read, also of rows out of sight, and nothing that takes no room. */
const SEEN = `(() => {
	const texts = document.createTreeWalker(document.querySelector("[data-transcript]") ?? document.head, NodeFilter.SHOW_TEXT);
	let seen = "";
	while (texts.nextNode()) if (!texts.currentNode.parentElement.closest(${JSON.stringify(AWAY)}) && texts.currentNode.parentElement.checkVisibility()) seen += texts.currentNode.data;
	return seen;
})()`;
const BRIEF = "Go on with the shop where the last one stopped.";
const THEIRS = ["reviewer finished", "Checks finished", "Night watch", "Search is done and on main."];
const FOOT = `[...document.querySelectorAll("[data-transcript-answer-foot]")].at(-1)`;

const walk = (viewport: Viewport) => {
	const where = viewport.phone ? "phone" : "desktop";
	it(`leaves out what isn't the person's on a ${where}`, { skip: BROWSER_SKIP, timeout: 60_000 }, async (t) => {
		const steps = [{ by: "Polish", text: BRIEF, answers: ["I go on with it."] } as const, ...THREAD];
		const thread = await openThread({ viewport, signal: t.signal, steps });
		const { browser, page } = thread;
		const seen = () => browser.evaluate<string>(SEEN);
		const shoot = async (name: string) => {
			const folder = process.env.QUIET_SHOTS;
			if (folder === undefined) return;
			for (const scheme of ["dark", "light"] as const) {
				await browser.colorScheme(scheme);
				await rest(500);
				await browser.screenshot(join(folder, `away-${where}-${name}-${scheme}.png`));
			}
		};
		const up = async () => {
			await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 1`);
			await browser.wait(`${SEEN}.includes("The checkout should be ready")`);
			await browser.wait(`document.querySelector('[data-transcript-edge="start"]') !== null`);
		};
		try {
			await thread.open();
			await browser.wait(`${SEEN}.includes("Search is fast now")`);
			await rest(600);
			if (OPENS_AT_END)
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-transcript-to-end]").hasAttribute("data-shown")`),
					false,
					"it opens at its end",
				);
			await shoot("end");
			await up();
			const calm = await seen();
			for (const words of [...THEIRS, "updates"]) assert.ok(!calm.includes(words), words);
			// All that needs the person, what people said, and the agent's own work in one line.
			for (const words of [
				"I could not open the staging shop",
				"Admin for an agent",
				"Can we have the prices in euro too?",
				"Looks good to me.",
				"Ran a command",
			])
				assert.ok(calm.includes(words), words);
			// What it was begun with is one line at its top, and no other message of an agent's is there.
			assert.equal(calm.split("Message from").length, 2);
			assert.ok(!calm.includes(BRIEF));
			assert.deepEqual(
				await browser.evaluate(
					`[...document.querySelectorAll(${JSON.stringify(AWAY)})].map((row) => row.getBoundingClientRect().height).filter((high) => high !== 0)`,
				),
				[],
			);
			await shoot("top");
			await browser.evaluate(`document.querySelector("[data-studio-said] > button").click()`);
			await browser.wait(`${SEEN}.includes(${JSON.stringify(BRIEF)})`);

			// Copy, Quote and the time come under the pointer, or at a finger's press on the answer.
			await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 1e6`);
			await rest(400);
			const there = () =>
				browser.evaluate<boolean>(
					`(() => { const foot = ${FOOT}; return getComputedStyle(foot).opacity === "1" && foot.getBoundingClientRect().height > 1; })()`,
				);
			assert.equal(await there(), false);
			const answer = () =>
				browser.evaluate<{ x: number; y: number }>(
					`(() => { const { left, top } = ${FOOT}.closest("[data-transcript-answer]").getBoundingClientRect(); return { x: left + 40, y: top + 12 }; })()`,
				);
			const tap = async () => {
				const at = await answer();
				await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
				await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				await rest(400);
			};
			if (viewport.phone) await tap();
			else await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await answer()) });
			await rest(400);
			assert.equal(await there(), true);
			await shoot("asked");
			if (viewport.phone) {
				await tap();
				assert.equal(await there(), false);
			}

			// What comes from others while the person looks leaves only its answer.
			await thread.say({ by: "Checks", text: "Another word of the checks" });
			await thread.answered();
			await rest(500);
			assert.ok(!(await seen()).includes("Another word"));

			// The link to one of them shows it, whole, and no other.
			const [link] = await browser.evaluate<string[]>(`(() => {
				const row = [...document.querySelectorAll(${JSON.stringify(AWAY)})].find((one) => one.textContent.includes("reviewer finished"));
				const entry = row.dataset.scrollAnchor.replace("entry:", "");
				const conversation = document.querySelector("[data-transcript]").dataset.transcript;
				return [location.pathname + "/-/~c/" + conversation + "/~entry/" + entry + location.search];
			})()`);
			await page.open(link ?? "");
			await browser.wait(`${SEEN}.includes("Not checked: a cart with more than forty rows")`);
			assert.ok(!(await seen()).includes("Checks finished"));

			// Raised in Pi, the level brings them all back as lines, at once.
			await thread.detail(3);
			await browser.wait(`${SEEN}.includes("updates") || ${SEEN}.includes("Checks finished")`);
			assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(AWAY)})`), null);
			await thread.detail(1);
			await browser.wait(`!${SEEN}.includes("Checks finished") && !${SEEN}.includes("updates")`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await thread.close();
		}
	});
};

describe("a chat at Pi's own Detail level", { concurrency: 2 }, () => {
	for (const viewport of [PHONE, DESKTOP]) walk(viewport);
});
