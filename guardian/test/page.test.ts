// Guardian's settings and its card in a real browser, narrow and wide. It needs Chromium: CHROMIUM_BIN names it, and
// without one the test is skipped.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { looks } from "../../tasks/test/looks.ts";
import { world } from "./world.ts";

const VIEW = { width: 390, height: 844, phone: true };
const SHOTS = "/tmp/pi-guardian";
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;
const DOUBT = "You asked to look around, not to make files.";

test("a person adds a rule, and answers the card of a call it holds", { skip, timeout: 180_000 }, async () => {
	await mkdir(SHOTS, { recursive: true });
	let page!: OpenedPage;
	const w = await world(async (plugins) => {
		page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
		return { server: page.server, person: page.as, close: () => page.close(context) };
	});
	const { browser } = page;
	/** Presses the last button that says `text`: the one of the sheet on top. */
	const press = async (text: string) => {
		const button = `[...document.querySelectorAll("button, [role=option], [role=menuitemradio]")].filter((each) => each.innerText.trim().startsWith(${JSON.stringify(text)}) && !each.disabled).at(-1)`;
		await browser.wait(`${button} !== undefined`);
		await browser.evaluate(
			`(document.querySelectorAll("[data-test-press]").forEach((old) => old.removeAttribute("data-test-press")), ${button}.setAttribute("data-test-press", ""))`,
		);
		await browser.click("[data-test-press]");
	};
	const shows = (text: string) => browser.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);
	try {
		await w.rules([{ tool: "", pattern: "git push", action: "review" }], {
			first: [`{"outcome":"ask","reason":"${DOUBT}"}`],
		});
		await page.open(`/at/w/${w.home}/t/${w.guardian()}/settings`);
		await shows("git push");
		await looks(page, SHOTS, "settings", VIEW);

		await press("Add a rule");
		await shows("Only when it matches");
		await browser.type('input[placeholder="git push|rm -rf"]', "touch");
		// Turns the page wide and back, which mustn't lose what was typed.
		await looks(page, SHOTS, "rule", VIEW);
		await press("Ask me");
		await press("Let a model check it");
		await press("Save");
		await shows("touch");

		const session = await w.session([callAnswer("bash", { command: "touch made" })]);
		const done = w.send(session, "Look around");
		await w.asked();
		await page.open(`/at/w/${session}?app=pi.coding.app`);
		await browser.wait('document.querySelector("[data-guardian-reason]") !== null');
		await looks(page, SHOTS, "card", VIEW);
		assert.equal(await browser.evaluate('document.querySelector("[data-guardian-reason]").value'), DOUBT);
		await browser.type("[data-guardian-reason]", " Ask me next time.");
		await browser.click("[data-guardian-no]");
		assert.match(await done, /Reason: .*Ask me next time\./);
		await looks(page, SHOTS, "answered", VIEW);
		assert.deepEqual(page.server.errors, []);
	} catch (error) {
		await browser.screenshot(`${SHOTS}/failed.png`);
		throw error;
	} finally {
		await w.close();
	}
});
