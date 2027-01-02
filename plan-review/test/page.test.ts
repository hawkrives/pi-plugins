// The review beside a session in a real browser: a whole page, since it opens by itself when the agent hands a plan over,
// and a reload keeps what the person wrote. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { skip, VIEW } from "../../tasks/test/page.ts";
import { PlanStore } from "../store.ts";
import { FIRST, handOver, SECOND, sessionWith } from "./world.ts";

type HeldStore = Reference<typeof PlanStore>;

const SHOTS = "/tmp/pi-plan-review";
/** The part that starts on `line`. */
const part = (line: number) => `[data-plan-part="${line}"]`;

test(
	"a person comments on a plan, sends it back, and sees what the agent changed",
	{ skip, timeout: 240_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-plan-review-page-")));
		const plugins = [...(await installed(dir, ["plan-review"])), TEST_MODEL_PROVIDER];
		const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
		const { browser, server } = page;
		const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
		const lacks = (selector: string) => browser.wait(`document.querySelector('${selector}') === null`);
		const says = (selector: string, words: string) =>
			browser.wait(`document.querySelector('${selector}')?.innerText.includes(${JSON.stringify(words)})`);
		const comment = async (line: number, words: string) => {
			await browser.click(`${part(line)} [data-plan-comment]`);
			await has(`${part(line)} [data-plan-form]`);
			await browser.type(`${part(line)} [data-plan-form] textarea`, words);
			await browser.click("[data-plan-form-save]");
			await lacks("[data-plan-form]");
			await says(`${part(line)} [data-plan-note]`, words);
		};
		try {
			const script = [handOver(FIRST), "Please review it.", handOver(SECOND), "Here it is again.", "On it."];
			const { session, say } = await sessionWith(server, page.as, dir, script);
			await page.open(`/at/w/${session}`);

			// Nothing handed over yet, opened by hand.
			await has("[data-coding-add]");
			await browser.click("[data-coding-add]");
			await browser.click('[data-coding-add-item="natsume.plan-review.pane"]');
			await says("[data-plan-pane]", "No plans yet");
			await looks(page, SHOTS, "empty", VIEW);

			await say("Plan it.");
			await says("[data-plan-pane]", "Rotate the session tokens");
			await has(`${part(11)} svg[role]`);
			await has("[data-plan-card]");
			await looks(page, SHOTS, "plan", VIEW);

			// On a step and on the drawn diagram.
			await comment(8, "Keep only the hash");
			await comment(11, "Show the expiry too");

			// On words in a step, picked with the mouse.
			await browser.evaluate(`(() => {
			const walk = document.createTreeWalker(document.querySelector('${part(9)}'), NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walk.nextNode())) {
				const at = node.nodeValue.indexOf("privilege change");
				if (at < 0) continue;
				getSelection().setBaseAndExtent(node, at, node, at + "privilege change".length);
			}
		})()`);
			await browser.click("[data-plan-comment-selection]");
			await says("[data-plan-form]", "privilege change");

			// A reload keeps the notes, and what is being typed.
			await browser.type("[data-plan-form] textarea", "Which ones?");
			await browser.wait(`document.querySelector("[data-plan-form] textarea").value === "Which ones?"`);
			await page.open(await browser.evaluate<string>("location.pathname + location.search"));
			await browser.wait(`document.querySelector("[data-plan-form] textarea")?.value === "Which ones?"`);
			await browser.wait(`document.querySelectorAll("[data-plan-note]").length === 2`);
			await looks(page, SHOTS, "notes", VIEW);
			await browser.click("[data-plan-form-save]");
			await browser.wait(`document.querySelectorAll("[data-plan-note]").length === 3`);

			// Changed, and taken back.
			await browser.click(`${part(9)} [data-plan-note-edit]`);
			await browser.type(`${part(9)} [data-plan-form] textarea`, " List them.");
			await browser.click("[data-plan-form-save]");
			await says(`${part(9)} [data-plan-note]`, "Which ones? List them.");
			await comment(3, "Never mind");
			await browser.click(`${part(3)} [data-plan-note-remove]`);
			await lacks(`${part(3)} [data-plan-note]`);
			await browser.wait(`document.activeElement.matches('${part(3)} [data-plan-comment]')`);

			// What goes is shown before it goes.
			await browser.click("[data-plan-finish]");
			await has("[data-plan-send]");
			await browser.click('[data-plan-verdict="changes"]');
			await browser.type("[data-plan-whole]", "Close.");
			await says("[data-plan-preview]", "Close.");
			await says("[data-plan-preview]", "Keep only the hash");
			await browser.click("[data-plan-exact] summary");
			await says("[data-plan-exact]", '<plan-review document="');
			// The verdict and the button stand under what they send, and stay in view however long that is.
			await browser.wait(`(() => {
				const at = (selector) => document.querySelector(selector).getBoundingClientRect();
				const { left, top, width, height } = at("[data-plan-send]");
				const seen = document.elementFromPoint(left + width / 2, top + height / 2);
				return (
					seen?.closest("[data-plan-send]") != null &&
					at("[data-plan-whole]").bottom < at("[data-plan-verdict]").top &&
					at("[data-plan-verdict]").bottom < top
				);
			})()`);
			await says("[data-plan-send]", "Submit");
			// No `looks` here: a change of width draws the session's area anew, which shuts the sheet.
			await browser.screenshot(`${SHOTS}/finish.png`);
			await browser.colorScheme("dark");
			await browser.screenshot(`${SHOTS}/finish-dark.png`);
			const exact = await browser.evaluate<string>('document.querySelector("[data-plan-exact] pre").textContent');
			assert.match(
				exact,
				/<note lines="9">[\s\S]*<selected>privilege change<\/selected>\n<text>Which ones\? List them\./,
			);
			await browser.click("[data-plan-send]");
			await lacks("[data-plan-send]");
			await has("[data-plan-sent]");

			// The revision: the notes are gone, and what changed is marked.
			await says("[data-plan-pane]", "Version 2");
			await says(part(8), "Changed");
			await says(part(9), "New");
			await has("[data-plan-gone]");
			await lacks("[data-plan-note]");
			await browser.click(`${part(8)} [data-plan-changed] summary`);
			await says(`${part(8)} [data-plan-changed]`, "Store the token itself");
			// Each change in turn, a new part too.
			await says("[data-plan-pane]", "4 changes");
			for (const at of [part(8), part(9), part(12), "[data-plan-gone]", part(8)]) {
				await browser.click("[data-plan-next]");
				await browser.wait(`document.activeElement.closest('${at}') !== null`);
			}
			await looks(page, SHOTS, "changed", VIEW);

			// On a phone. Going back to the wider page shuts it.
			await browser.size({ width: 390, height: 844, phone: true });
			await browser.click("[data-plan-finish]");
			await has("[data-plan-send]");
			await browser.screenshot(`${SHOTS}/finish-narrow.png`);
			await browser.size(VIEW);
			await lacks("[data-plan-send]");

			await browser.click("[data-plan-finish]");
			await has("[data-plan-send]");
			await browser.click("[data-plan-send]");
			await lacks("[data-plan-send]");
			await says("[data-plan-pane]", "Approved by");
			await browser.wait('document.activeElement.hasAttribute("data-plan-heading")');
			await lacks("[data-plan-comment]");
			await looks(page, SHOTS, "approved", VIEW);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);

test(
	"a comment on text that is gone, and one still being written, stay on screen",
	{ skip, timeout: 240_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-plan-review-page-")));
		const plugins = [...(await installed(dir, ["plan-review"])), TEST_MODEL_PROVIDER];
		const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
		const { browser, server } = page;
		const says = (selector: string, words: string) =>
			browser.wait(`document.querySelector('${selector}')?.innerText.includes(${JSON.stringify(words)})`);
		try {
			const { session } = await sessionWith(server, page.as, dir, []);
			const store = <T>(use: (store: HeldStore, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				server.host.root(async (ctx) => use(await ctx.get(PlanStore, {}), ctx), context);
			const at = { session, plan: "d1" };
			const last = "Tell people which devices are signed in.";
			await store(async (to, ctx) => {
				await to.submit({ session, plan: "d0", name: "Move the backups", text: "# Move the backups\n" }, ctx);
				await to.submit({ ...at, name: "Rotate the session tokens", text: FIRST }, ctx);
				const note = { ...at, person: page.as.person, round: 1, words: "" };
				await to.add({ ...note, start: 7, end: 7, text: "Name it sessions" }, ctx);
				await to.add({ ...note, start: 19, end: 19, text: "By mail?" }, ctx);
			});
			await page.open(`/at/w/${session}`);
			await browser.wait('document.querySelector("[data-coding-add]") !== null');
			await browser.click("[data-coding-add]");
			await browser.click('[data-coding-add-item="natsume.plan-review.pane"]');
			await says(part(19), "By mail?");
			// Drawn last, it moves what is below it.
			await browser.wait(`document.querySelector('${part(11)} svg[role]') !== null`);
			await browser.click(`${part(19)} [data-plan-comment]`);
			await browser.wait('document.querySelector("[data-plan-form]") !== null');
			await browser.type("[data-plan-form] textarea", "Half a thought");
			await browser.wait('document.querySelector("[data-plan-form] textarea").value === "Half a thought"');
			// Another part's button goes back to it, rather than throw it away.
			await browser.click(`${part(7)} [data-plan-comment]`);
			await browser.wait('document.activeElement.matches("[data-plan-form] textarea")');
			assert.equal(
				await browser.evaluate('document.querySelector("[data-plan-form] textarea").value'),
				"Half a thought",
			);

			// The agent hands over a version without that line.
			await store((to, ctx) => to.submit({ ...at, name: "Rotate the session tokens", text: SECOND }, ctx));
			await says("[data-plan-adrift]", "By mail?");
			await says("[data-plan-adrift]", last);
			await browser.wait('document.querySelector("[data-plan-adrift] textarea")?.value === "Half a thought"');
			await browser.wait(
				`document.querySelector("[data-plan-adrift] [data-plan-form]").innerText.includes("${last}")`,
			);
			await says(part(7), "Name it sessions");
			await looks(page, SHOTS, "adrift", VIEW);
			await browser.click("[data-plan-finish]");
			await says("[data-plan-preview]", "By mail?");
			await browser.wait('document.body.innerText.includes("still writing")');
			await browser.screenshot(`${SHOTS}/finish-unadded.png`);
			await browser.wait('document.querySelector("[data-sheet-frame] button[aria-label]") !== null');
			// A newer version comes while the person looks at what they send: this isn't a review of that one.
			await store((to, ctx) =>
				to.submit({ ...at, name: "Rotate the session tokens", text: `${SECOND}\nMore.\n` }, ctx),
			);
			await says("[data-plan-pane]", "Version 3");
			await says("[data-plan-preview]", "Version 2");
			await browser.click("[data-plan-send]");
			await browser.wait('document.body.innerText.includes("handed over a newer version")');
			const now = await store((to, ctx) => to.read({ session, plan: "d1" as never, person: page.as.person }, ctx));
			assert.deepEqual([now.plan.verdict, now.notes.length], ["", 2]);
			await browser.back();
			await browser.wait('document.querySelector("[data-plan-send]") === null');

			// The other plan, and back.
			await browser.click("[data-plan-choice]");
			await browser.wait('document.querySelectorAll("[role=option]").length === 2');
			await browser.click("[role=option]:last-of-type");
			await says("[data-plan-pane]", "Move the backups");
			await browser.wait('document.querySelector("[data-plan-adrift]") === null');
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
