// The row a person reads stays where it is while older ones are drawn over it and the agent works, also where the browser
// keeps no row, as Safari's does for a whole visit now and then. Chromium always keeps it, so here it is told not to. And as
// on an iPhone, where a finger put down as the older rows come has the page's own writes to the list undone.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BROWSER_SKIP, callAnswer, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openThread, REPORT, type Step } from "./thread.ts";
import { together } from "./together.ts";

const { it, run } = together("The row a person reads", 2);

const steps = Array.from({ length: 60 }, (_, at): Step => {
	const calls = Array.from({ length: 4 }, (_, n) => callAnswer("bash", { command: `echo ${n}` }));
	const answers = [
		...calls,
		`Turn ${at}. ${"What was asked is on main, and nothing waits.\n\n".repeat(1 + (at % 4))}`,
	];
	return at % 3 === 0 ? { by: "you", text: `Question ${at}`, answers } : { by: "Polish", text: REPORT, answers };
});
const LIST = `document.querySelector("[data-transcript-scroller]")`;
const START = `document.querySelector('[data-transcript-edge="start"]') !== null`;

/** A turn up to near the top of what is drawn, and how far each frame then painted has the row in sight from its place. */
const READ = `(async () => {
	const list = ${LIST};
	const rows = list.firstElementChild;
	// As it is painted: after everybody else's look at the new sizes.
	const painted = () => new Promise((done) => requestAnimationFrame(() => {
		const last = new ResizeObserver(() => { last.disconnect(); done(); });
		last.observe(list);
	}));
	list.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
	list.scrollTop = Math.min(690, list.scrollTop - 300);
	await painted();
	const from = list.getBoundingClientRect().top;
	const row = [...rows.children].find((one) => one.dataset.rowKey !== "edge" && one.getBoundingClientRect().height > 0 && one.getBoundingClientRect().bottom > from + 60);
	const top = row.getBoundingClientRect().top;
	let off = 0;
	for (const end = performance.now() + 900; performance.now() < end; ) {
		await painted();
		off = Math.max(off, row.isConnected ? Math.abs(row.getBoundingClientRect().top - top) : Infinity);
	}
	return { off, rows: rows.children.length };
})()`;

/** The page takes itself for Safari's: `before27` has nothing that keeps a row. */
const SAFARI = (before27: boolean) => `(() => {
	const really = CSS.supports.bind(CSS);
	CSS.supports = (...said) =>
		said[0] === "font" ? true : said[0] === "overflow-anchor" && ${before27} ? false : really(...said);
})()`;

/**
 * Up a little, and let go. As the older rows come a finger is down again and flicks: the list goes on from where the finger
 * had it, whatever was written meanwhile. How far each frame painted has the row in sight from where the finger took it.
 */
const FLICK = `(async () => {
	const list = ${LIST};
	const rows = list.firstElementChild;
	const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
	let finger = false;
	Object.defineProperty(list, "scrollTop", { configurable: true, get, set(to) { if (!finger) set.call(list, to); } });
	const frame = () => new Promise(requestAnimationFrame);
	const painted = () => new Promise((done) => {
		const last = new ResizeObserver(() => { last.disconnect(); done(); });
		last.observe(list);
	});
	const touch = (type, down) => {
		const event = new Event(type, { bubbles: true });
		const at = [{ identifier: 0, target: rows, clientX: 200, clientY: 0 }];
		Object.defineProperty(event, "touches", { value: down ? at : [] });
		Object.defineProperty(event, "changedTouches", { value: at });
		rows.dispatchEvent(event);
	};
	const before = rows.children.length;
	touch("touchstart", true);
	touch("touchmove", true);
	list.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
	list.scrollTop = Math.min(900, list.scrollTop - 40);
	await frame();
	await painted();
	let at = list.scrollTop;
	const from = list.getBoundingClientRect().top;
	const row = [...rows.children].find((one) => one.dataset.rowKey !== "edge" && one.getBoundingClientRect().height > 0 && one.getBoundingClientRect().bottom > from + 60);
	let top = row.getBoundingClientRect().top;
	const come = new Promise((done) => {
		const seen = new MutationObserver(() => { seen.disconnect(); finger = true; done(); });
		seen.observe(rows, { childList: true });
	});
	touch("touchend", false);
	// The finger takes the list where it was painted last.
	(async () => {
		while (!finger) {
			at = list.scrollTop;
			top = row.getBoundingClientRect().top;
			await frame();
			await painted();
		}
	})();
	await Promise.race([come, new Promise((done) => setTimeout(done, 2000))]);
	const came = finger;
	finger = true;
	let [off, gone] = [0, 0];
	const look = () => { off = Math.max(off, Math.abs(row.getBoundingClientRect().top - top - gone)); };
	if (came) {
		touch("touchstart", true);
		for (let step = 0; step < 24; step++) {
			await frame();
			if (step === 8) touch("touchend", false);
			else if (step < 8) touch("touchmove", true);
			if (at > 6) { at -= 6; gone += 6; }
			set.call(list, at);
			await painted();
			look();
		}
	}
	finger = false;
	// Longer than a move of the page's own may be taken for undone: the next turn begins with one.
	let still = performance.now();
	let high = rows.offsetHeight;
	while (performance.now() - still < 1200) {
		await frame();
		if (rows.offsetHeight !== high || rows.style.marginBlockStart !== "") still = performance.now();
		high = rows.offsetHeight;
		await painted();
		look();
	}
	delete list.scrollTop;
	return { off, came, before, rows: rows.children.length };
})()`;

for (const before27 of [true, false])
	it(
		`stays under a finger put down as older ones come, in Safari ${before27 ? "before 27" : "27"}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const script = [...Array.from({ length: 60 }, () => callAnswer("bash", { command: "sleep 1" })), "Done."];
			const { browser, close, open, say } = await openThread({ viewport: PHONE, steps, script, beside: [] });
			try {
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SAFARI(before27) });
				await open();
				await browser.wait(`document.querySelector('[data-studio-chat="rest"]') !== null`);
				await say({ by: "you", text: "Go on" });
				await browser.wait(`document.querySelector("[data-composer-stop]") !== null`);
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				let came = 0;
				for (let turn = 0; turn < 5 && !(await browser.evaluate<boolean>(START)); turn++) {
					const read = await browser.evaluate<{
						readonly off: number;
						readonly came: boolean;
						readonly rows: number;
					}>(FLICK);
					if (read.came) came++;
					assert.ok(read.off <= 3, `turn ${turn}: ${read.off}px off with ${read.rows} rows`);
				}
				assert.ok(came >= 1, `older rows came ${came} times`);
				await browser.click("[data-transcript-to-end] button");
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				await say({ by: "you", text: "And one more thing\n".repeat(12) });
				await browser.wait(`${LIST}.textContent.includes("And one more thing")`);
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				await browser.wait(`${LIST}.firstElementChild.style.marginBlockStart === ""`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await close();
			}
		},
	);

for (const keeps of [true, false])
	it(
		`stays in its place where the browser ${keeps ? "keeps" : "doesn't keep"} it`,
		{ skip: BROWSER_SKIP },
		async () => {
			const script = [...Array.from({ length: 60 }, () => callAnswer("bash", { command: "sleep 1" })), "Done."];
			const { browser, close, open, say } = await openThread({ viewport: PHONE, steps, script, beside: [] });
			try {
				if (!keeps) await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SAFARI(false) });
				await open();
				await browser.wait(`document.querySelector('[data-studio-chat="rest"]') !== null`);
				await say({ by: "you", text: "Go on" });
				await browser.wait(`document.querySelector("[data-composer-stop]") !== null`);
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				if (!keeps)
					await browser.evaluate(`(() => {
					const none = new CSSStyleSheet();
					none.replaceSync("[data-transcript-scroller] { overflow-anchor: none !important; }");
					document.adoptedStyleSheets = [...document.adoptedStyleSheets, none];
				})()`);
				const count = `${LIST}.firstElementChild.children.length`;
				const first = await browser.evaluate<number>(count);
				// On and on, to where the conversation starts.
				for (let turn = 0; turn < 12 && !(await browser.evaluate<boolean>(START)); turn++) {
					const read = await browser.evaluate<{ readonly off: number; readonly rows: number }>(READ);
					assert.ok(read.off <= 3, `turn ${turn}: ${read.off}px off with ${read.rows} rows`);
				}
				assert.ok((await browser.evaluate<number>(count)) > 2 * first, "older rows came");
				// Safari has them only at rest, a few each time.
				if (keeps) assert.equal(await browser.evaluate(START), true);
				// Back at its end the chat follows again.
				await browser.click("[data-transcript-to-end] button");
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				await say({ by: "you", text: "And one more thing\n".repeat(12) });
				await browser.wait(`${LIST}.textContent.includes("And one more thing")`);
				await browser.wait(`${LIST}.scrollHeight - ${LIST}.clientHeight - ${LIST}.scrollTop <= 4`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await close();
			}
		},
	);

run();
