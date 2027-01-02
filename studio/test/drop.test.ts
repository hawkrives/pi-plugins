// A file dragged over a conversation: Pi's drop area covers all of it, whatever layers Pi or a plugin has in there, on every
// page that takes files. DROP_SHOTS=<folder> keeps pictures; DROP_BARE=1 looks at Pi without Studio. Skipped without
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { homeWorld } from "./home-world.ts";
import { sized } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("The drop area", 2);
const BESIDE = ["worktrees", "replies", "dictation", "limits"];
const there = (selector: string) => `(document.querySelector(${JSON.stringify(selector)}) !== null)`;

/** Drags a file over the zone in sight, and says what is drawn over its area, once that has come. */
const OVER = `(async () => {
	const zone = [...document.querySelectorAll("[data-attach-drop]")].find((each) => each.checkVisibility());
	const files = new DataTransfer();
	files.items.add(new File(["x"], "plan.txt", { type: "text/plain" }));
	const scrim = zone.querySelector(":scope > [data-attach-drop-scrim]");
	for (let turn = 0; turn < 60 && getComputedStyle(scrim).opacity !== "1"; turn++) {
		zone.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: files }));
		await new Promise((done) => setTimeout(done, 50));
	}
	// All that is in there answers, also what lets a press through: what is on top is what is seen.
	const all = new CSSStyleSheet();
	all.replaceSync("[data-attach-drop] *, [data-attach-drop] *::before, [data-attach-drop] *::after { pointer-events: auto !important }");
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, all];
	const { left, right, top, bottom } = scrim.getBoundingClientRect();
	const found = new Set();
	const look = (x, y) => {
		const at = document.elementFromPoint(x, y);
		// What holds the area shows past its round corners.
		if (at !== null && !scrim.contains(at) && !at.contains(scrim)) found.add(at.tagName + "." + at.getAttribute("class"));
	};
	for (let y = top + 2; y < Math.min(bottom, innerHeight); y += 6)
		for (let x = left + 2; x < Math.min(right, innerWidth); x += 12) look(x, y);
	document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== all);
	return { shown: getComputedStyle(scrim).opacity === "1", high: bottom - top, found: [...found] };
})()`;
const AWAY = `[...document.querySelectorAll("[data-attach-drop]")].find((each) => each.checkVisibility())
	.dispatchEvent(new DragEvent("dragleave", { bubbles: true }))`;

for (const viewport of [DESKTOP, PHONE])
	it(`covers all of a page that takes files, on ${sized(viewport)}`, { skip: BROWSER_SKIP }, async () => {
		const world = await homeWorld({ viewport, beside: BESIDE, studio: process.env.DROP_BARE === undefined });
		const { browser, page, server, say, model, session, project } = world;
		const dragged = async (what: string) => {
			const { shown, high, found } = await browser.evaluate<{ shown: boolean; high: number; found: string[] }>(OVER);
			if (process.env.DROP_SHOTS !== undefined)
				for (const scheme of ["dark", "light"] as const) {
					await browser.colorScheme(scheme);
					await new Promise((done) => setTimeout(done, 400));
					await browser.screenshot(
						join(process.env.DROP_SHOTS, `${what}-${sized(viewport).slice(2)}-${scheme}.png`),
					);
				}
			await browser.evaluate(AWAY);
			assert.ok(shown && high > 100, `${what}: the drop area shows`);
			assert.deepEqual(found, [], `${what}: nothing lies over it`);
		};
		try {
			const busy = await model("Busy", [callAnswer("bash", { command: "sleep 600" }), "Done."]);
			const works = await session("Find a cheaper phone plan", 0, busy);
			const shop = await project("storefront", busy);
			await server.host.root(async (ctx) => {
				const share = withTicks(await ctx.get(Workspace, { workspace: works }), "share");
				await share?.setPrivate({ private: true }, ctx);
			}, context);
			const lines = Array.from({ length: 60 }, (_, nth) => `${nth + 1}. A line about phone plans.`).join("\n\n");
			await page.open(`/at/w/${works}?app=${CodingApp}`);
			await browser.wait(there("[data-composer-field]"));
			// Two that wait for their turn, and the list scrolled away from its end.
			await say(works, lines);
			await say(works, "Which plan is cheapest for me?");
			await say(works, "And one with data in Portugal");
			await browser.wait(there('[data-transcript-action="edit"]'));
			await browser.wait(there("[data-coding-here]"));
			await browser.size({ ...viewport, height: 520 });
			await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 0`);
			await dragged("session");
			await browser.size(viewport);
			const pages = [
				["project", `/at/w/${shop}?app=${CodingApp}`],
				["new", `/?app=${CodingApp}`],
				["home", "/"],
			] as const;
			// A phone's are the same ones, in a window as narrow.
			for (const [what, path] of viewport === PHONE ? pages.slice(-1) : pages) {
				await page.open(path);
				await browser.wait(there("[data-composer-field]"));
				await new Promise((done) => setTimeout(done, 600));
				await dragged(what);
			}
		} finally {
			await world.close();
		}
	});

run();
