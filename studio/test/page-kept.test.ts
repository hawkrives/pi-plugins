// Coding's page kept while another app is shown, on a phone. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { StudioHome } from "../plugin.ts";
import { app, card, isHome, open, shows, TUTOR } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("Coding's page, kept", 2);

const CHAT = "[data-coding-session]";
/** All of Coding's that is on the page and seen, wherever it was put. */
const SEEN = `[...document.querySelectorAll("[data-coding-app], [data-coding-session], [data-coding-drawer], [data-coding-drawer-kept], [data-studio-title], [data-coding-rail-open]")].filter((each) => each.checkVisibility()).length`;
const answered = `document.querySelector("[data-transcript]").textContent.includes("merchant id")`;

it("stands as it was once a person is back, with what came meanwhile", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(PHONE);
	const { browser, server } = page;
	try {
		await browser.wait(answered);
		await browser.evaluate(`void (window.chat = document.querySelector("${CHAT}"))`);
		const same = `window.chat === document.querySelector("${CHAT}") && window.chat.checkVisibility()`;
		assert.equal(await browser.evaluate(same), true);

		// Pi keeps the list of sessions beside the page once it was open.
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
		await new Promise((next) => setTimeout(next, 700));
		await browser.evaluate("history.back()");
		await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
		await new Promise((next) => setTimeout(next, 700));

		// Out of sight, all of it, and nothing of it in the bar.
		await browser.click(app(StudioHome));
		await isHome(page);
		assert.equal(await browser.evaluate(SEEN), 0);
		assert.equal(await browser.evaluate("window.chat.isConnected"), true);

		// What comes meanwhile isn't seen by anyone: it waits for the person, and is there when they are back.
		const author = { kind: "person", person: page.as.person, name: "You" } as const;
		await server.host.root(
			async (ctx) =>
				(await ctx.get(SessionControl, { session: sessionOf(made.asks) })).send(
					{ text: "One more thing", author, requestId: "meanwhile", whenBusy: "followUp" },
					ctx,
				),
			context,
		);
		await browser.wait(
			`document.querySelector('${card(made.asks)} [data-studio-creature]')?.dataset.mood === "failed" || document.querySelector('${card(made.asks)} [data-studio-creature]')?.dataset.mood === "wants"`,
		);
		await browser.click(app(TUTOR));
		await browser.wait(`document.querySelector("[data-studio-needs]") !== null`);
		assert.equal(await browser.evaluate(SEEN), 0);
		await browser.click(app(CodingApp));
		await shows(page, made.asks);
		await browser.wait(`${same} && window.chat.textContent.includes("One more thing")`);
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-coding-app]").length`), 1);

		// Seen for a moment it is read, as ever.
		await new Promise((next) => setTimeout(next, 2_500));

		// Another session from Home is that one, and Back goes on as ever.
		await browser.click(app(StudioHome));
		await isHome(page);
		// The one just read moves down first: Home takes no press meant for what stood there.
		await browser.wait(
			`document.querySelector('${card(made.asks)} [data-studio-creature]')?.dataset.mood === "asleep"`,
		);
		await new Promise((next) => setTimeout(next, 1_000));
		await browser.settled(card(made.quiet));
		await browser.click(card(made.quiet));
		await browser.wait(`document.querySelector('[data-coding-session="${made.quiet}"]')?.checkVisibility() === true`);
		await browser.evaluate("history.back()");
		await isHome(page);
		assert.equal(await browser.evaluate(SEEN), 0);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("goes with its app on a desktop, as Pi has it", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(DESKTOP);
	const { browser } = page;
	try {
		await browser.wait(answered);
		await browser.click(app(StudioHome));
		await isHome(page);
		await browser.wait(`document.querySelector("[data-coding-app]") === null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

run();
