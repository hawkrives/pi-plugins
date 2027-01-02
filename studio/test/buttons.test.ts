// Buttons as a finger meets them on a phone: small to look at in a card, 44 high to press, large where one runs from edge
// to edge, and on a desktop as they were. BUTTONS_SHOTS keeps pictures. Skipped without PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	PHONE,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { open, sized, TUTOR } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("Studio's buttons in a browser", 3);

const SHOTS = process.env.BUTTONS_SHOTS;
const REVIEW = '[data-mine="Review…"]';
const DECLINE = '[data-mine="Decline"]';

/** A session whose agent asked for Admin: Pi's own card, "Decline" beside "Review…". */
async function asked(viewport: Viewport) {
	const { page, say } = await open(viewport);
	const { browser, server } = page;
	const session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const code = `await tools.pi__things__workspace__ask_elevation({ workspace: ${JSON.stringify(pi)}, why: "To add a plugin." });`;
		const script = [callAnswer("codemode", { code }), "I asked."];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, name: "Asker", script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: page.as.person } as const;
		const made = { workspace: pi, name: "Asks", input: { model }, by };
		return (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace;
	}, context);
	await page.open(`/at/w/${session}?app=${CodingApp}`);
	await say("Ask me");
	await browser.wait(`document.querySelector("[data-transcript]")?.textContent.includes("I asked.")`);
	await browser.wait(mark("Review…"));
	await browser.wait(mark("Decline"));
	return page;
}

/** Finds the last button that says `words` and names it by them, for a selector to have it. */
const mark = (words: string) => `(() => {
	const button = [...document.querySelectorAll('[class*="button-module_root"]')].findLast((each) => each.textContent === ${JSON.stringify(words)});
	button?.setAttribute("data-mine", ${JSON.stringify(words)});
	return button !== undefined && button.getBoundingClientRect().height > 0;
})()`;

/** A finger put down and lifted at one place. */
async function tap(page: OpenedPage, x: number, y: number) {
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
	await page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function shoot(page: OpenedPage, name: string) {
	if (SHOTS === undefined) return;
	for (const scheme of ["dark", "light"] as const) {
		await page.browser.colorScheme(scheme);
		await new Promise((done) => setTimeout(done, 400));
		await page.browser.screenshot(`${SHOTS}/${name}-${scheme}.png`);
	}
}

/** Which button answers `past` pixels over the edge of `selector`'s upper and lower side, by its words. */
const answers = (page: OpenedPage, selector: string, past: number) =>
	page.browser.evaluate<(string | null)[]>(`(() => {
		const { left, width, top, bottom } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
		return [top - ${past}, bottom + ${past}].map((y) =>
			document.elementFromPoint(left + width / 2, y)?.closest("button")?.textContent ?? null);
	})()`);

it("shows a card's buttons small on a phone and answers a finger beside them", { skip: BROWSER_SKIP }, async () => {
	const page = await asked(PHONE);
	const { browser } = page;
	try {
		await shoot(page, "card-phone");
		const [review, decline] = [await browser.box(REVIEW), await browser.box(DECLINE)];
		assert.equal(review.height, 36);
		assert.deepEqual([decline.y, decline.height], [review.y, review.height], "one line, one height");
		assert.deepEqual(await answers(page, REVIEW, 3), ["Review…", "Review…"]);
		assert.deepEqual(await answers(page, DECLINE, 3), ["Decline", "Decline"]);
		assert.deepEqual(await answers(page, REVIEW, 5), [null, null], "and no further than 44");

		// Nothing to scroll sideways for it.
		const wide = await browser.evaluate(`[...document.querySelectorAll("*")]
			.filter((each) => /auto|scroll/.test(getComputedStyle(each).overflowX) && each.contains(document.querySelector('${REVIEW}')))
			.some((each) => each.scrollWidth > each.clientWidth)`);
		assert.equal(wide, false);

		// Two over each other, as close as Pi puts any: each has all that is seen of it.
		await browser.evaluate(`(() => {
			const pile = document.createElement("div");
			pile.style.cssText = "position: fixed; inset: 200px auto auto 40px; z-index: 9; display: grid; gap: 4px";
			for (const words of ["One", "Two", "Three"]) {
				const button = document.querySelector('${REVIEW}').cloneNode();
				button.textContent = button.dataset.mine = words;
				pile.append(button);
			}
			pile.id = "pile";
			document.body.append(pile);
		})()`);
		for (const words of ["One", "Two", "Three"])
			assert.deepEqual(await answers(page, `[data-mine="${words}"]`, -1), [words, words]);
		await browser.evaluate(`document.querySelector("#pile").remove()`);

		// A real finger, just over the button's edge.
		await tap(page, review.x + review.width / 2, review.y - 3);
		await browser.wait(mark("Approve"));
		assert.equal((await browser.box('[data-mine="Approve"]')).height, 36);
		await shoot(page, "sheet-phone");
		await browser.wait(mark("Close"));
		// Pressed once it has risen: before, it moves away from under the pointer.
		await browser.wait(`document.querySelector("[data-sheet-frame]").getAnimations().length === 0`);
		await browser.click('[data-mine="Close"]');
		await browser.wait(`document.querySelector('[data-mine="Approve"]') === null`);
		const again = await browser.box(DECLINE);
		await tap(page, again.x + again.width / 2, again.y + again.height + 3);
		await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("Declined by")`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("keeps a button large that ends a sheet from edge to edge, on a phone", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(PHONE);
	const { browser } = page;
	const press = async (words: string) => {
		await browser.wait(mark(words));
		await browser.click(`[data-mine="${words}"]`);
	};
	try {
		await page.open(`/?app=${TUTOR}`);
		await press("New topic");
		await browser.wait(mark("Create topic"));
		assert.equal((await browser.box('[data-mine="Create topic"]')).height, 44);

		// Pi's own: a thing is made with a button across the sheet's foot.
		const shop = `[...document.querySelectorAll("[data-coding-row]")].find((row) => row.textContent.includes("shop"))`;
		await page.open(`/?app=${CodingApp}`);
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`${shop} !== undefined`);
		const id = await browser.evaluate<string>(`${shop}.dataset.codingRow`);
		await page.open(`/at/w/${id}/-/~settings?app=${CodingApp}`);
		await browser.wait(mark("Create link"));
		assert.equal((await browser.box('[data-mine="Create link"]')).height, 36);
		await browser.evaluate(`document.querySelector('[data-mine="Create link"]').scrollIntoView({ block: "center" })`);
		await shoot(page, "settings-phone");
		const row = (words: string) =>
			`[...document.querySelectorAll("button")].find((each) => each.textContent.startsWith(${JSON.stringify(words)}))`;
		await browser.wait(`${row("New")} !== undefined`);
		await browser.evaluate(`${row("New")}.click()`);
		await browser.wait(`${row("Project")} !== undefined`);
		await browser.evaluate(`${row("Project")}.click()`);
		const make = '[class*="_make_step_foot"] > button';
		await browser.wait(`document.querySelector('${make}') !== null`);
		assert.equal((await browser.box(make)).height, 44);
		await shoot(page, "make-phone");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it(`leaves a card's buttons as they were on ${sized(DESKTOP)}`, { skip: BROWSER_SKIP }, async () => {
	const page = await asked(DESKTOP);
	const { browser } = page;
	try {
		assert.equal((await browser.box(REVIEW)).height, 32);
		assert.deepEqual(await answers(page, REVIEW, 2), [null, null]);
		await shoot(page, "card-desktop");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

run();
