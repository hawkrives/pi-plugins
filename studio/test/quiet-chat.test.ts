// A conversation with much going on, as a person reads it: what isn't a person's is a grey line, several are
// one, a press unfolds and folds them, and what needs the person is never folded. All this with Pi's Detail level high;
// how a chat is without it is in quiet-away.test.ts. A desktop and a phone, one test each.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; QUIET_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { openThread, REPORT } from "./thread.ts";

const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** What is there to read, also of rows out of sight, and nothing that is folded. */
const SEEN = `(() => {
	const texts = document.createTreeWalker(document.querySelector("[data-transcript]"), NodeFilter.SHOW_TEXT);
	let seen = "";
	while (texts.nextNode()) if (texts.currentNode.parentElement.checkVisibility()) seen += texts.currentNode.data;
	return seen;
})()`;
const UPDATES = "[data-studio-updates]";
const SAID = "[data-studio-said]";
/** Those not in a folded run. */
const LINE = `[data-scroll-anchor]:not([data-studio-tucked]) ${SAID} > button`;
const LONG = "Not checked: a cart with more than forty rows";

const walk = (viewport: Viewport) =>
	it(
		`keeps the chat calm on a ${viewport.phone ? "phone" : "desktop"}`,
		{ skip: BROWSER_SKIP, timeout: 60_000 },
		async (t) => {
			const thread = await openThread({ viewport, signal: t.signal });
			const { browser, page } = thread;
			const seen = () => browser.evaluate<string>(SEEN);
			const shoot = async (name: string) => {
				const folder = process.env.QUIET_SHOTS;
				if (folder === undefined) return;
				await rest(400);
				for (const scheme of ["light", "dark"] as const) {
					await browser.colorScheme(scheme);
					await browser.screenshot(join(folder, `${viewport.phone ? "phone" : "desktop"}-${name}-${scheme}.png`));
				}
			};
			/** Marks the button at `at` of those `selector` finds and brings it in sight: a list under a finger moves. */
			const take = async (selector: string, at: number, as: string) => {
				await browser.evaluate(`(() => {
				document.querySelector('[data-taken="${as}"]')?.removeAttribute("data-taken");
				const one = [...document.querySelectorAll(${JSON.stringify(selector)})].at(${at});
				one.setAttribute("data-taken", "${as}");
				one.scrollIntoView({ block: "center" });
			})()`);
				await rest(300);
				return `[data-taken="${as}"]`;
			};
			const top = (selector: string) =>
				browser.evaluate<number>(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top`);
			try {
				await thread.detail(3);
				await thread.open();
				await browser.wait(`${SEEN}.includes("Search is fast now")`);
				// Pi draws what is further up as it is scrolled to.
				await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 1`);
				await browser.wait(`${SEEN}.includes("The checkout should be ready")`);
				await browser.wait(`document.querySelectorAll(${JSON.stringify(UPDATES)}).length === 1`);

				// One line each, without a bubble; the words of several in a row aren't there, only how many they are.
				const before = await seen();
				assert.match(before, /Message from Pi UI polish and session fixes/);
				for (const words of [LONG, "Checks finished", "reviewer finished"])
					assert.ok(!before.includes(words), words);
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll(${JSON.stringify(UPDATES)})].map((one) => one.textContent.replace(/ · .*/, ""))`,
					),
					["3 updates"],
				);
				const line = await browser.evaluate<{ high: number; ground: string }>(`(() => {
				const bubble = [...document.querySelectorAll(${JSON.stringify(SAID)})].at(-1).parentElement;
				return { high: bubble.getBoundingClientRect().height, ground: getComputedStyle(bubble).backgroundColor };
			})()`);
				assert.ok(line.high <= 30, `${line.high} high`);
				assert.equal(line.ground, "rgba(0, 0, 0, 0)");

				// What a person said, a failure, a question and what waits on the person stand as ever.
				for (const words of [
					"Can we have the prices in euro too?",
					"Looks good to me.",
					"I could not open the staging shop",
					"Admin for an agent",
					"Night watch",
				])
					assert.ok(before.includes(words), words);
				// Who failed is said in Pi's words, and leads to its conversation.
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll('[data-transcript-sender="subagent"] [data-transcript-sender-open]')].some((way) => /^Open .+ · failed$/.test(way.getAttribute("aria-label")))`,
					),
					true,
				);
				await shoot("folded");

				// A press shows the whole of it in its place, with nothing left to show more of, and the way to its session.
				const agent = await take(LINE, 0, "agent");
				const at = await top(agent);
				await browser.click(agent);
				await browser.wait(`${SEEN}.includes(${JSON.stringify(LONG)})`);
				await rest(200);
				assert.ok((await top(agent)) <= at + 1 && (await top(agent)) > 40, "still in sight");
				assert.ok(!(await seen()).includes("Show more"));
				assert.ok((await seen()).includes(REPORT.slice(-60)));
				assert.equal(await browser.evaluate(`document.documentElement.scrollWidth <= innerWidth`), true);
				await browser.wait(there("[data-studio-way]"));
				await shoot("unfolded");

				// It can be copied as any words.
				const copied = await browser.evaluate<string>(`(() => {
				const text = document.querySelector('[data-studio-said="open"]').nextElementSibling;
				getSelection().selectAllChildren(text);
				const said = getSelection().toString();
				getSelection().removeAllRanges();
				return said;
			})()`);
				assert.ok(copied.includes("The cart is on main") && copied.includes(LONG));

				// Left for that session and back, it is as it was left.
				await browser.click("[data-studio-way]");
				await browser.wait(`location.pathname.includes(${JSON.stringify(thread.polish)})`);
				await browser.evaluate("history.back()");
				await browser.wait(`location.pathname.includes(${JSON.stringify(thread.chat)})`);
				await browser.wait(
					`document.querySelector("[data-transcript]") !== null && ${SEEN}.includes(${JSON.stringify(LONG)})`,
				);

				// A second press folds it.
				await browser.click(await take(LINE, 0, "agent"));
				await browser.wait(`!${SEEN}.includes(${JSON.stringify(LONG)})`);

				// Several unfold to a line each, which unfold as any; folded, they are one again.
				const several = await take(UPDATES, 0, "several");
				await browser.click(several);
				await browser.wait(`${SEEN}.includes("reviewer finished")`);
				assert.ok((await seen()).includes("Checks finished: 214 passed"));
				await browser.click(await take("[data-studio-in-run] [data-studio-said] > button", 2, "report"));
				await browser.wait(`${SEEN}.includes(${JSON.stringify(LONG)})`);
				assert.ok(!(await seen()).includes("Show more"));
				await take(UPDATES, 0, "several");
				await shoot("updates");
				await browser.click(several);
				await browser.wait(`!${SEEN}.includes("reviewer finished")`);
				assert.ok(!(await seen()).includes(LONG));

				// One that is read is not folded over, and stays where it is, as others come.
				const last = await take(LINE, -1, "last");
				await browser.click(last);
				await browser.wait(`${SEEN}.includes("Search is done and on main.")`);
				for (const text of ["First new", "Second new"]) await thread.say({ by: "Polish", text });
				await thread.answered();
				await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length >= 6`);
				assert.ok((await seen()).includes("Search is done and on main."));

				// The link to a message inside a folded run unfolds both, again and again.
				const anchor = await browser.evaluate<string>(
					`[...document.querySelectorAll("[data-studio-tucked]")].find((row) => row.textContent.includes("reviewer finished")).dataset.scrollAnchor`,
				);
				const entry = anchor.replace("entry:", "");
				const conversation = await browser.evaluate<string>(
					`document.querySelector("[data-transcript]").dataset.transcript`,
				);
				const link = await browser.evaluate<string>(
					`location.pathname + "/-/~c/${conversation}/~entry/${entry}" + location.search`,
				);
				await page.open(link);
				await browser.wait(
					`document.querySelector("[data-transcript]") !== null && ${SEEN}.includes(${JSON.stringify(LONG)})`,
				);
				await browser.wait(
					`document.querySelector("[data-reveal-entry]").getBoundingClientRect().top < innerHeight / 2`,
				);
				await shoot("jumped");
				const jumped = await take(`[data-reveal-entry] ${SAID} > button`, 0, "jumped");
				await browser.click(jumped);
				await browser.wait(`!${SEEN}.includes(${JSON.stringify(LONG)})`);
				await browser.evaluate(`(() => {
					const link = Object.assign(document.createElement("a"), { href: ${JSON.stringify(link)}, textContent: "again" });
					document.querySelector("[data-transcript]").append(link);
					link.click();
					link.remove();
				})()`);
				await browser.wait(`${SEEN}.includes(${JSON.stringify(LONG)})`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await thread.close();
			}
		},
	);

describe("a chat with much going on", { concurrency: 2 }, () => {
	for (const viewport of [PHONE, DESKTOP]) walk(viewport);
});

it(
	"brings what is unfolded in sight, and leaves it there as messages come",
	{ skip: BROWSER_SKIP, timeout: 45_000 },
	async (t) => {
		const steps = [
			...Array.from({ length: 5 }, () => ({ by: "you", text: "and?", answers: [REPORT] }) as const),
			{ by: "Polish", text: REPORT, answers: ["Fine."] },
			{ by: "Polish", text: `${REPORT}\n\n${REPORT}\n\n${REPORT}` },
		] as const;
		const thread = await openThread({ viewport: DESKTOP, signal: t.signal, beside: [], steps });
		const { browser } = thread;
		/** Where the line at `at` and the end of its text stand, from the list's upper edge, and how high that is. */
		const stands = (at: number) =>
			browser.evaluate<{ line: number; end: number; high: number }>(`(() => {
			const list = document.querySelector("[data-transcript-scroller]").getBoundingClientRect();
			const line = [...document.querySelectorAll(${JSON.stringify(SAID)})][${at}];
			const text = line.parentElement.getBoundingClientRect();
			return { line: line.getBoundingClientRect().top - list.top, end: text.bottom - list.top, high: list.height };
		})()`);
		const press = (at: number) =>
			browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${SAID} > button`)})][${at}].click()`);
		try {
			await thread.detail(4);
			await thread.open();
			await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length === 2`);
			await rest(400);
			// All of it where there is room.
			await press(0);
			await rest(300);
			const short = await stands(0);
			assert.ok(short.line >= 0 && short.end <= short.high, JSON.stringify(short));
			await press(0);
			await rest(300);
			// A longer one from its line on, also at the end of the conversation, which follows what comes.
			await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 1e6`);
			await rest(300);
			await press(1);
			await rest(300);
			const long = await stands(1);
			assert.ok(long.end > long.high && long.line >= 30 && long.line <= 60, JSON.stringify(long));
			for (const text of ["One more", "And one"]) await thread.say({ by: "Polish", text });
			await thread.answered();
			await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length === 4`);
			await rest(300);
			assert.deepEqual(await stands(1), long);
			assert.deepEqual(browser.errors, []);
		} finally {
			await thread.close();
		}
	},
);

it(
	"keeps the line pressed in sight in a conversation that isn't as long as the page",
	{ skip: BROWSER_SKIP, timeout: 45_000 },
	async (t) => {
		const steps = [
			{ by: "Polish", text: `${REPORT}\n\n${REPORT}\n\n${REPORT}\n\n${REPORT}`, answers: ["Fine."] },
		] as const;
		const thread = await openThread({ viewport: PHONE, signal: t.signal, beside: [], steps });
		const { browser } = thread;
		try {
			await thread.detail(4);
			await thread.open();
			await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length === 1`);
			await rest(400);
			await browser.click(`${SAID} > button`);
			await rest(300);
			const [line, over] = await browser.evaluate<[number, number]>(`(() => {
				const list = document.querySelector("[data-transcript-scroller]");
				const { top } = document.querySelector(${JSON.stringify(SAID)}).getBoundingClientRect();
				return [top - list.getBoundingClientRect().top, list.scrollHeight - list.clientHeight];
			})()`);
			assert.ok(over > 200, `its text is longer than the page, by ${over}`);
			assert.ok(line >= 30 && line <= 300, `the line stands at ${line}`);
		} finally {
			await thread.close();
		}
	},
);

it(
	"leaves a text that fits the page where it was pressed, with an answer under it",
	{
		skip: BROWSER_SKIP,
		timeout: 45_000,
	},
	async (t) => {
		const answer = Array.from(
			{ length: 7 },
			(_, n) => `Line ${n + 1}: the shop is fine, nothing waits on you today.`,
		);
		const steps = [
			...Array.from({ length: 3 }, () => ({ by: "you", text: "and?", answers: [REPORT] }) as const),
			{ by: "Polish", text: REPORT.slice(0, 420), answers: [answer.join("\n\n")] },
		] as const;
		const thread = await openThread({ viewport: PHONE, signal: t.signal, beside: [], steps });
		const { browser } = thread;
		const line = () =>
			browser.evaluate<number>(
				`document.querySelector(${JSON.stringify(SAID)}).getBoundingClientRect().top - document.querySelector("[data-transcript-scroller]").getBoundingClientRect().top`,
			);
		try {
			await thread.detail(4);
			await thread.open();
			await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length === 1`);
			await rest(400);
			assert.ok((await line()) >= 0, "it is in sight to be pressed");
			await browser.click(`${SAID} > button`);
			await rest(400);
			const after = await line();
			assert.ok(after >= 30 && after <= 300, `the line stands at ${after}`);
			// The last of its lines too, clear of the buttons over the chat's foot.
			await browser.click(`${SAID} > button`);
			await thread.say({ by: "Polish", text: REPORT.slice(0, 420) });
			await thread.answered();
			await browser.wait(`document.querySelectorAll(${JSON.stringify(SAID)}).length === 2`);
			await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTop = 1e6`);
			await rest(400);
			await browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${SAID} > button`)})][1].click()`);
			await rest(400);
			const [end, buttons] = await browser.evaluate<[number, number]>(
				`[[...document.querySelectorAll(${JSON.stringify(SAID)})][1].parentElement.getBoundingClientRect().bottom, document.querySelector("[data-composer-field]").getBoundingClientRect().top]`,
			);
			assert.ok(end <= buttons, `its text ends at ${end}, the buttons begin at ${buttons}`);
		} finally {
			await thread.close();
		}
	},
);
