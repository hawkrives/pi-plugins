// The replies as a person meets them: a session in Coding, an answer, the pills above the box, a press.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; REPLIES_SHOTS=<folder> keeps screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { installedForFile } from "../../tasks/test/installed.ts";

const PLUGINS = await installedForFile(["replies"]);
const BOX = "[data-coding-session] [data-message]";
const PILLS = `[...document.querySelectorAll("[data-tung-replies] [data-tung-reply]")]`;
const labels = `${PILLS}.map((pill) => pill.textContent)`;
const shows = (...texts: string[]) => `JSON.stringify(${labels}) === ${JSON.stringify(JSON.stringify(texts))}`;
const says = (text: string) => `document.body.textContent.includes(${JSON.stringify(text)})`;

const REPLIES = [
	"Commit it",
	"Test it on a phone first",
	"Now fix the footer overlap",
	"Show me the whole diff before you commit",
];
/** As a model quotes it: with the Markdown's signs, which the page doesn't show. */
const KEY = "Shall I `commit it`, or **test it** on a phone first?";
const MARK = `[...document.querySelectorAll("[data-tung-mark]")]`;

it("offers replies after an answer, sends the pressed one, and takes them away", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage(
		{ plugins: [...PLUGINS, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, colorScheme: "dark" },
		context,
	);
	const { browser, server } = page;
	const shot = async (name: string) => {
		if (process.env.REPLIES_SHOTS === undefined) return;
		// The transcript's words fade in.
		await new Promise((resolve) => setTimeout(resolve, 1_200));
		await browser.screenshot(join(process.env.REPLIES_SHOTS, `${name}.png`));
	};
	try {
		await page.open(`/?app=${CodingApp}`);
		await browser.wait(`document.querySelector("[data-coding-rail]") !== null`);
		const root = await browser.evaluate<WorkspaceId>(
			`document.querySelector("[data-coding-rail]").dataset.codingRail`,
		);
		// The test model answers by how many answers a request holds: the replies' request, holding none, always gets
		// the first text, so the session's own first answer is that list too.
		const script = [
			JSON.stringify({ key: KEY, replies: REPLIES }),
			"The cart drawer no longer flickers: its height was measured before the font had loaded.\n\n- The drawer now waits for the font.\n- The footer is as it was.\n\nThe tests pass on this machine. Shall I `commit it`, or test it on a phone first?",
			"Committed as 3f2a91c.",
		];
		const provider = await testModelProvider(server, { workspace: root, by: page.as, script }, context);
		await server.host.root(async (ctx) => {
			const by = { kind: "person", person: page.as.person } as const;
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const input = { workspace: root, name: "Cart drawer flicker", input: { model }, by };
			await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx);
		}, context);

		// From Coding's sidebar into the session.
		const row = `[...document.querySelectorAll("[data-coding-sidebar] a")].find((a) => a.textContent.includes("Cart drawer flicker"))`;
		await browser.wait(`${row} !== undefined`);
		await browser.evaluate(`${row}.click()`);
		await browser.type(BOX, "Fix the footer overlap and the cart flicker.");
		assert.equal(await browser.evaluate(`document.querySelector("[data-tung-replies]") === null`), true);
		const send = () => browser.click("[data-coding-session] [data-composer-send]");
		await send();
		const all = shows(...REPLIES);
		await browser.wait(all);
		await browser.type(BOX, "Go on.");
		await send();
		await browser.wait(says("The tests pass"));
		await browser.wait(all);
		const above = async () => {
			const [pills, field] = [await browser.box("[data-tung-replies]"), await browser.box("[data-composer-field]")];
			assert.ok(pills.y + pills.height <= field.y, "the pills stand above the box");
			const invite = await browser.box("[data-coding-here]");
			assert.ok(invite.y >= pills.y && invite.y + invite.height <= field.y, "the invite icon stands in their row");
			assert.ok(pills.x >= field.x && pills.x + pills.width <= field.x + field.width + 1, "and within it");
		};
		await above();
		// The key words are marked in the last answer alone, under each of their lines.
		const marked = async (what: string) => {
			await browser.wait(`${MARK}.length === 1 && ${MARK}[0].children.length > 0`);
			const off = await browser.evaluate<string[]>(`(() => {
				const answer = ${MARK}[0].closest("[data-transcript-answer]");
				if (answer !== [...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1)) return ["not the last answer"];
				const code = answer.querySelector("code");
				const range = document.createRange();
				range.setStart(code.previousSibling, code.previousSibling.data.indexOf("Shall"));
				range.setEnd(code.nextSibling, code.nextSibling.data.length);
				const strokes = [...${MARK}[0].children].map((one) => one.getBoundingClientRect());
				const wrong = [...range.getClientRects()].filter((r) => r.width >= 1 && !strokes.some((s) => s.left <= r.left + 1 && s.right >= r.right - 1 && s.top <= r.top + 1 && s.bottom >= r.bottom - 1));
				const before = document.createRange();
				before.setStart(code.previousSibling, 0);
				before.setEnd(code.previousSibling, 5);
				const first = before.getBoundingClientRect();
				if (strokes.some((s) => s.left < first.right - 1 && s.top < first.bottom - 4 && s.bottom > first.top + 4)) wrong.push("marks words before");
				return wrong.map((one) => JSON.stringify(one));
			})()`);
			assert.deepEqual(off, [], what);
		};
		await marked("desktop");
		const line = await browser.box("[data-tung-replies] fieldset");
		assert.ok(line.x + line.width <= (await browser.box("[data-coding-here]")).x, "clear of it");
		// One row, narrower than its pills in a small window, that a mouse's wheel scrolls to its end.
		const tops = `new Set(${PILLS}.map((pill) => pill.getBoundingClientRect().top)).size`;
		assert.equal(await browser.evaluate(tops), 1);
		await shot("desktop");

		// Kept over a reload, and on a phone.
		await browser.size(PHONE);
		await browser.reload();
		await browser.wait(all);
		await above();
		await marked("phone");
		assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
		assert.equal(await browser.evaluate(tops), 1);
		await shot("phone");
		const scrolled = await browser.evaluate<boolean>(
			`(() => { const row = document.querySelector("[data-tung-replies] fieldset"); row.dispatchEvent(new WheelEvent("wheel", { deltaY: 2000, bubbles: true })); return row.scrollLeft > 0 && ${PILLS}.at(-1).getBoundingClientRect().right <= row.getBoundingClientRect().right; })()`,
		);
		assert.equal(scrolled, true, "the last pill comes into sight");
		await shot("phone-end");

		// A finger: a hold writes the reply while the finger is still down, letting go gives the box the focus; a finger that
		// slides away first writes nothing; nothing is sent.
		const boxText = `document.querySelector(${JSON.stringify(BOX)}).textContent`;
		await browser.evaluate(`document.querySelector("[data-tung-replies] fieldset").scrollLeft = 0`);
		const pill = await browser.box("[data-tung-reply]");
		const at = { x: pill.x + pill.width / 2, y: pill.y + pill.height / 2 };
		const touch = (type: string, ...touchPoints: readonly { x: number; y: number }[]) =>
			browser.call("Input.dispatchTouchEvent", { type, touchPoints });
		const lit = `document.querySelector("[data-tung-reply][data-held]") !== null`;
		await touch("touchStart", at);
		await touch("touchMove", { x: at.x, y: at.y - 60 });
		await new Promise((resolve) => setTimeout(resolve, 600));
		await touch("touchEnd");
		assert.equal(await browser.evaluate(`${boxText}.includes("Commit it")`), false);
		await touch("touchStart", at);
		await browser.wait(`${lit} && ${boxText}.includes("Commit it")`);
		await shot("phone-held");
		// An iPhone brings the box above its keyboard only for focuses that may scroll: each one is, a second too.
		await browser.evaluate(
			`(() => { const focus = HTMLElement.prototype.focus; window.focuses = []; HTMLElement.prototype.focus = function (options) { if (this.matches("[data-message]")) window.focuses.push(options?.preventScroll === true); return focus.call(this, options); }; })()`,
		);
		await touch("touchEnd");
		await browser.wait(`!(${lit}) && document.activeElement.closest(${JSON.stringify(BOX)}) !== null`);
		assert.equal(await browser.evaluate("window.focuses.join()"), "false");
		// A keyboard as iOS raises it: the page keeps its height, the visual viewport loses 336px, nothing scrolls.
		const boxEnd = `document.querySelector("[data-composer-field]").getBoundingClientRect().bottom`;
		const rests = await browser.evaluate<number>(boxEnd);
		const keyboard = (height: number) =>
			browser.evaluate(
				`Object.defineProperty(visualViewport, "height", { configurable: true, value: innerHeight - ${height} }); visualViewport.dispatchEvent(new Event("resize"));`,
			);
		await keyboard(336);
		await browser.wait(`Math.abs(innerHeight - 336 - 8 - ${boxEnd}) <= 1`);
		assert.equal(await browser.evaluate(says("Shall I commit it")), true);
		await shot("phone-keyboard");
		// Another reply held with the keyboard up: the box stays where it is, and the keyboard's next change moves it once.
		// The box grows by a row just after the keyboard is up, and the pills go up with it: a person waits for that.
		await new Promise((resolve) => setTimeout(resolve, 600));
		const next = await browser.evaluate<{ x: number; y: number }>(
			`(() => { const { x, y } = ${PILLS}[1].getBoundingClientRect(); return { x: x + 40, y: y + 16 }; })()`,
		);
		await touch("touchStart", next);
		await browser.wait(`${boxText}.includes("Test it on a phone first")`);
		await touch("touchEnd");
		await keyboard(300);
		await browser.wait(`Math.abs(innerHeight - 300 - 8 - ${boxEnd}) <= 1`);
		await browser.call("Input.insertText", { text: " now" });
		await browser.wait(`${boxText}.trim() === "Commit it Test it on a phone first now"`);
		await shot("phone-edit");
		await browser.evaluate(`document.execCommand("selectAll")`);
		await browser.call("Input.insertText", { text: "Commit it" });
		await browser.wait(`${boxText}.trim() === "Commit it"`);
		await keyboard(0);
		await browser.evaluate("document.activeElement.blur()");
		await browser.wait(
			`Math.abs(${rests} - ${boxEnd}) <= 60 && document.querySelector("[data-main-foot]").style.marginBlockEnd === ""`,
		);
		await browser.evaluate("delete visualViewport.height");
		assert.equal(await browser.evaluate(says("Committed as")), false);
		await browser.size(DESKTOP);

		// A mouse holds a pill as a finger does; moving off before it is held writes nothing, and its click sends nothing.
		await browser.wait(`innerWidth > 1000 && ${PILLS}[1].getBoundingClientRect().height < 30`);
		await new Promise((resolve) => setTimeout(resolve, 500));
		const second = await browser.evaluate<{ x: number; y: number; width: number; height: number }>(
			`${PILLS}[1].getBoundingClientRect().toJSON()`,
		);
		const over = { x: second.x + second.width / 2, y: second.y + second.height / 2 };
		const mouse = (type: string, point: { x: number; y: number }) =>
			browser.call("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons: 1, clickCount: 1 });
		await mouse("mousePressed", over);
		await mouse("mouseMoved", { x: over.x, y: over.y - 200 });
		await new Promise((resolve) => setTimeout(resolve, 600));
		await mouse("mouseReleased", { x: over.x, y: over.y - 200 });
		assert.equal(await browser.evaluate(`${boxText}.includes("Test it on a phone first")`), false);
		await mouse("mouseMoved", over);
		await mouse("mousePressed", over);
		await browser.wait(`${lit} && ${boxText}.includes("Test it on a phone first")`);
		await shot("desktop-held");
		await mouse("mouseReleased", over);
		await browser.wait(`!(${lit}) && document.activeElement.closest(${JSON.stringify(BOX)}) !== null`);
		await shot("written");
		assert.equal(await browser.evaluate(says("Committed as")), false);

		// Over the arrow a mouse finds a pencil, and its press there edits; off it, the arrow is back.
		const icon = `${PILLS}[2].querySelector("[data-tung-reply-arrow]")`;
		const round = await browser.evaluate<{ x: number; y: number; width: number; height: number }>(
			`${icon}.getBoundingClientRect().toJSON()`,
		);
		const middle = { x: round.x + round.width / 2, y: round.y + round.height / 2 };
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...middle });
		await browser.wait(`${icon}.dataset.tungReplyArrow === "edit"`);
		await shot("desktop-pencil");
		await mouse("mousePressed", middle);
		await mouse("mouseReleased", middle);
		await browser.wait(`${boxText}.includes("Now fix the footer overlap")`);
		assert.equal(await browser.evaluate(says("Committed as")), false);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: middle.x + 60, y: middle.y });
		await browser.wait(`${icon}.dataset.tungReplyArrow === "send"`);

		// A press sends it, keeps what is in the box, and the replies go until the next answer brings its own.
		await browser.evaluate(
			`new MutationObserver(() => { if (document.querySelector("[data-tung-replies]") === null) window.wentAway = true; }).observe(document.body, { childList: true, subtree: true })`,
		);
		const words = await browser.box("[data-tung-reply]");
		const onWords = { x: words.x + words.width - 16, y: words.y + words.height / 2 };
		await mouse("mousePressed", onWords);
		await mouse("mouseReleased", onWords);
		await browser.wait(says("Committed as 3f2a91c."));
		await browser.wait(all);
		// The new answer doesn't hold the words the test model quotes: nothing is marked, the old answer neither.
		await browser.wait(`${MARK}.length === 0`);
		assert.equal(await browser.evaluate("window.wentAway"), true);
		assert.equal(await browser.evaluate(`${boxText}.includes("Test it on a phone first")`), true);
		await shot("sent");

		// On a phone, a tap on the arrow sends as one on the words does.
		await browser.size(PHONE);
		await browser.reload();
		await browser.wait(all);
		const sent = `[...document.querySelectorAll("[data-coding-session] *")].filter((one) => one.children.length === 0 && one.textContent === "Commit it").length`;
		const before = await browser.evaluate<number>(sent);
		const tip = await browser.box("[data-tung-reply-arrow]");
		await touch("touchStart", { x: tip.x + tip.width / 2, y: tip.y + tip.height / 2 });
		await touch("touchEnd");
		await browser.wait(`${sent} > ${before}`);
		await browser.wait(all);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
	}
});

it("has Paste first while something new is copied, also with no other pill", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage(
		{ plugins: [...PLUGINS, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, colorScheme: "light" },
		context,
	);
	const { browser, server } = page;
	const PASTE = `[data-tung-replies] [data-tung-action$="paste"]`;
	const pasteShown = `document.querySelector(${JSON.stringify(PASTE)}) !== null`;
	// The Android app's bridge, as `apps/android` gives it.
	const copy = (at: string, text: string) =>
		browser.evaluate(`(() => {
			window.PiRoamApp = { clip: () => ${JSON.stringify(at)}, paste: () => JSON.stringify({ text: ${JSON.stringify(text)}, files: [] }) };
			dispatchEvent(new Event("piroamclipboard"));
		})()`);
	const shot = async (name: string) => {
		if (process.env.REPLIES_SHOTS === undefined) return;
		await new Promise((resolve) => setTimeout(resolve, 1_200));
		await browser.screenshot(join(process.env.REPLIES_SHOTS, `${name}.png`));
	};
	try {
		await page.open(`/?app=${CodingApp}`);
		await browser.wait(`document.querySelector("[data-coding-rail]") !== null`);
		const root = await browser.evaluate<WorkspaceId>(
			`document.querySelector("[data-coding-rail]").dataset.codingRail`,
		);
		const script = [JSON.stringify({ key: KEY, replies: REPLIES }), "Done.", "Done again."];
		const provider = await testModelProvider(server, { workspace: root, by: page.as, script }, context);
		await server.host.root(async (ctx) => {
			const by = { kind: "person", person: page.as.person } as const;
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const input = { workspace: root, name: "Paste first", input: { model }, by };
			await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx);
		}, context);
		const row = `[...document.querySelectorAll("[data-coding-sidebar] a")].find((a) => a.textContent.includes("Paste first"))`;
		await browser.wait(`${row} !== undefined`);
		await browser.evaluate(`${row}.click()`);
		await browser.wait(`document.querySelector(${JSON.stringify(BOX)}) !== null`);

		// Nothing answered yet: Paste alone.
		await copy("text/plain:1", "copied words");
		await browser.wait(pasteShown);
		await browser.click(PASTE);
		await browser.wait(
			`document.querySelector(${JSON.stringify(BOX)}).textContent.includes("copied words") && !(${pasteShown})`,
		);

		// With replies, it is the first pill.
		await browser.click("[data-coding-session] [data-composer-send]");
		await browser.wait(shows(...REPLIES));
		await copy("text/plain:2", "more words");
		await browser.wait(pasteShown);
		assert.equal(
			await browser.evaluate(
				`document.querySelector("[data-tung-replies] fieldset").firstElementChild.matches('[data-tung-action$="paste"]')`,
			),
			true,
		);
		await shot("paste-first");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
