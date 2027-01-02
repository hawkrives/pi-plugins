// A phone's chat: one row at its foot at rest, the message box at the first press, which stays as it is with words in it, and the line
// under the box for whoever turns it on. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN;
// STUDIO_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { chat } from "./chat-foot-world.ts";
import { open, showLine, TUTOR } from "./pi.ts";
import { openThread } from "./thread.ts";
import { together } from "./together.ts";

const { it, run } = together("A chat's foot on a phone", 3);

const WRITE = "[data-studio-write]";
const TEXT = "[data-main-foot] [data-message]";
const MIC = "[data-tung-dictate]";
const NAME = "button[data-studio-title]";
const state = (is: string) => `document.querySelector('[data-studio-chat="${is}"]') !== null`;
const seen = (selector: string) => `document.querySelector(${JSON.stringify(selector)})?.checkVisibility() === true`;
/** The same of any of them: a phone's sidebar is a dialog too, out at its side. */
const anySeen = (selector: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].some((each) => each.checkVisibility({ visibilityProperty: true }) && each.getBoundingClientRect().left >= 0)`;
const focused = `document.activeElement === document.querySelector(${JSON.stringify(TEXT)})`;
const box = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`;
/** How high and wide `selector` answers a finger round its middle. */
const reach = (selector: string) => `(() => {
	const control = document.querySelector(${JSON.stringify(selector)});
	const { left, top, width, height } = control.getBoundingClientRect();
	const [x, y] = [left + width / 2, top + height / 2];
	const at = (dx, dy) => control.contains(document.elementFromPoint(x + dx, y + dy));
	const all = [...Array(43)].map((_, by) => by - 21);
	return all.every((by) => at(0, by)) && all.every((by) => at(by, 0));
})()`;
/** The end of the chat: how far below it goes on, and where its last words end. */
const END = `(() => {
	const words = [...document.querySelectorAll("[data-transcript-answer] p")].at(-1);
	let list = words;
	while (getComputedStyle(list).overflowY !== "auto") list = list.parentElement;
	return {
		left: Math.round(list.scrollHeight - list.clientHeight - Math.abs(list.scrollTop)),
		words: words.getBoundingClientRect().bottom,
		list: list.getBoundingClientRect().bottom,
	};
})()`;
type End = { readonly left: number; readonly words: number; readonly list: number };
type Rect = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
type Browser = Awaited<ReturnType<typeof chat>>["browser"];

const back = (browser: Browser) => browser.evaluate("history.back()");
const shoot = async (browser: Browser, name: string) => {
	const folder = process.env.STUDIO_SHOTS;
	if (folder === undefined) return;
	for (const scheme of ["dark", "light"] as const) {
		await browser.colorScheme(scheme);
		await new Promise((next) => setTimeout(next, 400));
		await browser.screenshot(join(folder, `chat-foot-${name}-${scheme}.png`));
	}
};
/** Puts a finger on the chat and takes it up by `by`. */
const swipe = async (browser: Browser, by: number) => {
	const touch = (type: string, y?: number) =>
		browser.call("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
	await touch("touchStart", 400);
	for (let step = 1; step <= 5; step++) await touch("touchMove", 400 - (by * step) / 5);
	await touch("touchEnd");
};

it("is one row at rest, and the whole box at the first press", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat();
	try {
		await browser.wait(state("rest"));
		for (const width of [320, 430, 390]) {
			await browser.size({ ...PHONE, width });
			await browser.wait(`innerWidth === ${width} && ${END}.left === 0`);
			const [pill, replies, end] = [
				await browser.evaluate<Rect>(box("[data-composer-field]")),
				await browser.evaluate<Rect>(box("[data-tung-replies]")),
				await browser.evaluate<End>(END),
			];
			assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			assert.ok(Math.abs(pill.top + pill.bottom - replies.top - replies.bottom) <= 1, "one line");
			assert.ok(replies.right <= pill.left && pill.right <= width - 12 + 1);
			// The chat goes on to the bottom under it, and its last words end above it.
			assert.ok(end.list >= pill.bottom, `the chat ends at ${end.list}`);
			assert.ok(end.words <= pill.top, `the last words end at ${end.words}, the row begins at ${pill.top}`);
			await shoot(browser, `rest-${width}`);
		}
		for (const [button, name] of [
			[WRITE, "Write a message"],
			[MIC, "Dictate. Hold for voice mode"],
		] as const) {
			assert.equal(await browser.evaluate(`document.querySelector("${button}").ariaLabel`), name);
			assert.equal(await browser.evaluate(reach(button)), true, name);
		}
		const [write, mic] = [await browser.evaluate<Rect>(box(WRITE)), await browser.evaluate<Rect>(box(MIC))];
		assert.ok(mic.left >= write.right, "the microphone is the outermost");

		// An iPhone raises its keyboard only for what has the focus as the press ends.
		assert.equal(
			await browser.evaluate(`(() => { document.querySelector("${WRITE}").click(); return ${focused}; })()`),
			true,
		);
		await browser.wait(`${state("open")} && ${seen("[data-composer-attach]")} && ${END}.left === 0`);
		assert.equal(await browser.evaluate(seen("[data-composer-footer]")), false, "the line stays away");
		assert.equal(await browser.evaluate(seen(WRITE)), false);
		await shoot(browser, "open");
		await back(browser);
		await browser.wait(`${state("rest")} && !(${focused}) && ${END}.left === 0`);

		// A sheet over it is no leaving: its own way back comes first.
		await browser.click(WRITE);
		await browser.wait(`${state("open")} && ${focused}`);
		await browser.click(NAME);
		await browser.wait(seen('[data-studio-act="more"]'));
		await new Promise((next) => setTimeout(next, 400));
		assert.equal(await browser.evaluate(seen('[data-studio-act="more"]')), true);
		await back(browser);
		await browser.wait(`!${seen('[data-studio-act="more"]')}`);
		assert.equal(await browser.evaluate(state("rest")), true);

		// Left empty it goes: by a press in the chat, by scrolling, by the keyboard put down.
		await browser.click(WRITE);
		await browser.wait(state("open"));
		await browser.click("[data-transcript-answer] li");
		await browser.wait(state("rest"));
		await browser.click(WRITE);
		await browser.wait(state("open"));
		await swipe(browser, -60);
		await browser.wait(state("rest"));
		await browser.click(WRITE);
		await browser.wait(state("open"));
		await browser.evaluate(`document.activeElement.blur()`);
		await browser.wait(state("rest"));
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

it("stays whole with words in it, and is a pill again once they are sent", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat();
	try {
		await browser.click(WRITE);
		await browser.type(TEXT, "Every two hours is enough for me, and please tell me on Telegram as well");
		await swipe(browser, -60);
		assert.equal(await browser.evaluate(state("open")), true, "one reads on while writing");
		// Read on or not, the place is kept, and what follows is measured at the end.
		await browser.evaluate(
			`(() => { const list = document.querySelector("[data-transcript-scroller]"); list.scrollTop = list.scrollHeight; })()`,
		);
		await browser.wait(`${END}.left === 0`);
		const high = async () => {
			const { top, bottom } = await browser.evaluate<Rect>(box("[data-composer-field]"));
			return bottom - top;
		};
		const whole = await high();
		// Left by a press in the chat, by Back and by a reload: only the cursor goes.
		await browser.click("[data-transcript-answer] li");
		await browser.wait(`!(${focused})`);
		await browser.click(TEXT);
		await browser.wait(focused);
		await back(browser);
		await browser.wait(`!(${focused})`);
		assert.equal(await browser.evaluate(state("open")), true);
		assert.equal(await high(), whole);
		await shoot(browser, "words");
		await browser.evaluate("location.reload()");
		await browser.wait(`${state("open")} && ${seen("[data-composer-send]")} && ${END}.left === 0`);
		assert.equal(await high(), whole);
		assert.ok(
			(await browser.evaluate<End>(END)).words <= (await browser.evaluate<Rect>(box("[data-composer-field]"))).top,
		);
		await browser.click(TEXT);
		await browser.wait(`${state("open")} && ${focused}`);
		await browser.click("[data-composer-send]");
		await browser.wait(`${state("rest")} && ${seen("[data-composer-stop]")}`);
		assert.equal(await browser.evaluate(reach("[data-composer-stop]")), true);
		await shoot(browser, "work");
		await browser.click("[data-composer-stop]");
		await browser.wait(`!${seen("[data-composer-stop]")}`);

		// Spoken, in the same row; Stop opens the box with the words, and no keyboard.
		await browser.click(MIC);
		await browser.wait(seen('[data-tung-dictating="recording"]'));
		const row = await browser.evaluate<Rect>(box("[data-composer-field]"));
		assert.deepEqual([row.left, row.right], [12, 378]);
		await shoot(browser, "recording");
		await browser.click('[data-tung-dictation="use"]');
		await browser.wait(`${state("open")} && document.querySelector("${TEXT}").textContent.includes("two hours")`);
		assert.equal(await browser.evaluate(focused), false);
		await browser.click("[data-composer-send]");
		await browser.wait(state("rest"));
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

it("opens with a quote, a reply held and a file", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat();
	const empty = async () => {
		await browser.click(TEXT);
		await browser.evaluate(`document.execCommand("selectAll")`);
		await browser.evaluate(`document.execCommand("delete")`);
		await back(browser);
		await browser.wait(state("rest"));
	};
	try {
		const { left, top } = await browser.evaluate<Rect>(box("[data-tung-reply]"));
		const touch = (type: string) =>
			browser.call("Input.dispatchTouchEvent", {
				type,
				touchPoints: type === "touchEnd" ? [] : [{ x: left + 40, y: top + 18 }],
			});
		await touch("touchStart");
		await browser.wait(state("open"));
		await touch("touchEnd");
		await browser.wait(`${focused} && document.querySelector("${TEXT}").textContent.includes("once each order")`);
		await empty();
		await browser.click("[data-transcript-answer] li");
		await browser.wait(`document.querySelector("[data-transcript-quote]") !== null`);
		await browser.evaluate(`[...document.querySelectorAll("[data-transcript-quote]")].at(-1).click()`);
		await browser.wait(`${state("open")} && ${focused}`);
		await empty();
		await browser.evaluate(`(() => {
			const files = new DataTransfer();
			files.items.add(new File(["one"], "log.txt", { type: "text/plain" }));
			document.querySelector("[data-attach-drop]").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: files }));
		})()`);
		await browser.wait(`${state("open")} && document.querySelector("${TEXT}").textContent.includes("log.txt")`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

/** What the line under the box has, and what a press on each opens. */
const LINE = [
	["[data-providers-model-trigger]", "[data-providers-search]"],
	["[data-providers-thinking]", "[role=option]"],
	["[data-tung-worktree]", "[role=dialog]"],
	["[data-sessions-location]", "[role=dialog]"],
	['[data-figure="context"]', '[data-figure-detail="context"]'],
	['[data-figure="cost"]', '[data-figure-detail="cost"]'],
] as const;

it("has the line back for whoever wants it, and all of it to press", { skip: BROWSER_SKIP }, async () => {
	const { browser, close, page, session } = await chat();
	const model = LINE[0][0];
	try {
		assert.equal(await browser.evaluate(seen(model)), false);
		await showLine(page);
		await browser.wait(`${state("rest")} && ${seen(model)}`);
		for (const [control, opens] of LINE) {
			await browser.click(control);
			await browser.wait(anySeen(opens));
			await new Promise((next) => setTimeout(next, 300));
			await back(browser);
			await browser.wait(`!${anySeen(opens)} && ${state("rest")}`);
			assert.ok((await browser.evaluate<string>("location.pathname")).includes(session), `Back from ${control}`);
		}
		await browser.evaluate("location.reload()");
		await browser.wait(`${state("rest")} && ${seen(model)}`);
		await shoot(browser, "line");
		await browser.click(WRITE);
		await browser.wait(`${state("open")} && ${seen('[data-figure="cost"]')}`);
		await back(browser);
		await browser.wait(state("rest"));
		await showLine(page, false);
		await browser.wait(`${state("rest")} && !${seen(model)}`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

it("has the keyboard alone where nothing else is on", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat({ beside: [] });
	try {
		await browser.wait(`${state("rest")} && ${END}.left === 0`);
		assert.equal(await browser.evaluate(reach(WRITE)), true);
		assert.ok((await browser.evaluate<End>(END)).words <= (await browser.evaluate<Rect>(box(WRITE))).top);
		await shoot(browser, "alone");
		// Turned, a phone is as wide as a small desktop, and has Pi's own box.
		await browser.size({ width: 844, height: 390, phone: true });
		await browser.wait(`document.querySelector("[data-studio-chat]") === null && ${seen("[data-composer-attach]")}`);
		await browser.size(PHONE);
		await browser.wait(state("rest"));
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

it(
	"has the agents at work on a ground of their own, and their list as wide as the box",
	{ skip: BROWSER_SKIP },
	async () => {
		const spawn = `try { await tools.pi__subagents__tools__spawn({ name: "our-coordinator", task: "Go on." }); } catch { await tools.bash({ command: "sleep 60" }); }`;
		const { browser, close, open } = await openThread({
			viewport: PHONE,
			beside: ["dictation"],
			steps: [
				{ by: "you", text: "Go on", answers: [callAnswer("codemode", { code: spawn }), "It is at work."] },
				// So much that its context is nearly full, which is said in figures there.
				{ by: "you", text: "word ".repeat(80_000), answers: ["I read all of it. ".repeat(60)] },
			],
		});
		const CHIP = "[data-subagents-summary]";
		const LIST = "[data-subagents-list]";
		const words = (selector: string) => `(() => {
		const range = document.createRange();
		range.selectNodeContents(document.querySelector(${JSON.stringify(selector)}));
		return range.getBoundingClientRect().toJSON();
	})()`;
		try {
			await open();
			await browser.wait(
				`${state("rest")} && ${seen(CHIP)} && document.querySelector('[data-figure="context"] [data-semantic="warning"]') !== null`,
			);
			const [chip, pill] = [
				await browser.evaluate<Rect>(box(CHIP)),
				await browser.evaluate<Rect>(box("[data-composer-field]")),
			];
			assert.ok(
				chip.right <= pill.left && Math.abs(chip.top + chip.bottom - pill.top - pill.bottom) <= 1,
				"one line",
			);
			assert.equal(await browser.evaluate(seen('[data-figure="context"]')), false, "the figure gives way");
			assert.equal(
				await browser.evaluate(
					`[...document.querySelectorAll("${CHIP} span")].every((each) => each.scrollWidth <= each.clientWidth + 1 || getComputedStyle(each).overflow === "visible")`,
				),
				true,
				"its words are whole",
			);
			assert.notEqual(
				await browser.evaluate(`getComputedStyle(document.querySelector("[data-main-foot]"), "::before").content`),
				"none",
				"no words of the chat between them",
			);
			await shoot(browser, "agents");
			await browser.click(CHIP);
			await browser.wait(seen(LIST));
			await new Promise((next) => setTimeout(next, 500));
			const [list, title, row, name, fold] = [
				await browser.evaluate<Rect>(box(LIST)),
				await browser.evaluate<Rect>(words(`${LIST} > :first-child`)),
				await browser.evaluate<Rect>(box("[data-subagents-row]")),
				await browser.evaluate<Rect>(words("[data-subagents-row] button span span")),
				await browser.evaluate<Rect>(words("[data-subagents-archived-fold]")),
			];
			assert.deepEqual([list.left, list.right, list.bottom], [12, pill.right, pill.top - 8]);
			assert.equal(row.bottom - row.top, 44);
			assert.deepEqual([name.left, fold.left], [title.left, title.left]);
			assert.ok(Math.abs(title.top - list.top - (list.bottom - fold.bottom)) <= 1, "the same room above and below");
			const middle = ({ top, bottom }: Rect) => (top + bottom) / 2;
			assert.ok(
				Math.abs(middle(name) - middle(title) - (middle(fold) - middle(name))) <= 1,
				"and between its lines",
			);
			await shoot(browser, "agents-open");
			assert.deepEqual(browser.errors, []);
		} finally {
			await close();
		}
	},
);

it("has the way to the chat's end in its row, left of the pill", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat();
	const END_WAY = "[data-transcript-to-end] button";
	const FIELD = "[data-composer-field]";
	const shown = (is: boolean) =>
		`getComputedStyle(document.querySelector("[data-transcript-to-end]")).opacity === "${is ? 1 : 0}"`;
	const up = `(() => {
		const list = document.querySelector("[data-transcript-scroller]");
		list.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
		list.scrollTop -= 150;
	})()`;
	try {
		for (const width of [320, 390]) {
			await browser.size({ ...PHONE, width });
			await browser.wait(`innerWidth === ${width} && ${state("rest")} && ${END}.left === 0 && ${shown(false)}`);
			const before = await browser.evaluate<Rect>(box(FIELD));
			await browser.evaluate(up);
			await browser.wait(shown(true));
			await new Promise((next) => setTimeout(next, 400));
			const [way, pill, replies] = [
				await browser.evaluate<Rect>(box(END_WAY)),
				await browser.evaluate<Rect>(box(FIELD)),
				await browser.evaluate<Rect>(box("[data-tung-replies]")),
			];
			assert.deepEqual(pill, before, "the pill stays where it is");
			assert.deepEqual([way.top, way.bottom, way.right], [pill.top, pill.bottom, pill.left - 8]);
			assert.equal(way.right - way.left, way.bottom - way.top);
			assert.ok(replies.right <= way.left && replies.top >= pill.top, "the replies give way, in one line");
			assert.equal(await browser.evaluate(reach(END_WAY)), true);
			await shoot(browser, `end-${width}`);
			await browser.click(END_WAY);
			await browser.wait(`${END}.left === 0 && ${shown(false)}`);
		}
		// Not in the way of what is said, and over the open box at its right end.
		await browser.evaluate(up);
		await browser.wait(shown(true));
		await browser.click(MIC);
		await browser.wait(seen('[data-tung-dictating="recording"]'));
		await browser.wait(`getComputedStyle(document.querySelector("${END_WAY}")).visibility === "hidden"`);
		const row = await browser.evaluate<Rect>(box(FIELD));
		assert.deepEqual([row.left, row.right], [12, 378]);
		await browser.click('[data-tung-dictation="use"]');
		await browser.wait(
			`${state("open")} && getComputedStyle(document.querySelector("${END_WAY}")).visibility === "visible"`,
		);
		await new Promise((next) => setTimeout(next, 400));
		const [way, open] = [await browser.evaluate<Rect>(box(END_WAY)), await browser.evaluate<Rect>(box(FIELD))];
		assert.ok(way.right === open.right && way.bottom <= open.top);
		assert.deepEqual(browser.errors, []);
	} finally {
		await close();
	}
});

it("leaves the box as it is under a mouse, however narrow the window", { skip: BROWSER_SKIP }, async () => {
	const { browser, close } = await chat({ viewport: DESKTOP });
	try {
		for (const width of [1280, 500]) {
			await browser.size({ ...DESKTOP, width });
			await browser.wait(`innerWidth === ${width} && ${seen("[data-composer-attach]")}`);
			assert.equal(await browser.evaluate(`document.querySelector("[data-studio-chat]")`), null);
			assert.equal(await browser.evaluate(seen("[data-providers-model-trigger]")), true);
			assert.equal(await browser.evaluate(seen(WRITE)), false);
		}
	} finally {
		await close();
	}
});

it(
	"has the line on a desktop always in Coding, and in another app's chat for whoever wants it",
	{ skip: BROWSER_SKIP },
	async () => {
		const { page, made } = await open(DESKTOP);
		const { browser } = page;
		const line = seen("[data-main-foot] [data-providers-model-trigger]");
		const lesson = `/at/w/${made.lesson}?app=${TUTOR}`;
		try {
			assert.equal(await browser.evaluate(line), true);
			await page.open(lesson);
			await browser.wait(`document.querySelector("[data-studio-lineless]") !== null && ${seen(TEXT)}`);
			assert.equal(await browser.evaluate(line), false);
			await shoot(browser, "other-app");
			// What a command opens on it has it to stand on.
			await browser.evaluate(`document.querySelector("[data-main-foot] [data-providers-model-trigger]").click()`);
			await browser.wait(`${line} && ${anySeen("[data-main-foot] [aria-expanded='true']")}`);
			await shoot(browser, "other-app-leant");
			await page.open(lesson);
			await browser.wait(`document.querySelector("[data-studio-lineless]") !== null`);
			await showLine(page);
			await browser.wait(line);
			await shoot(browser, "other-app-line");
			await page.open(`/at/w/${made.quiet}`);
			await browser.wait(line);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	},
);

run();
