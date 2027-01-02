// What the pages share, measured: each app's name at one height and one edge, and the Inbox a list like the others, its
// words under the name and its times in one column. And the words on a red button, in light and dark. PAGES_SHOTS keeps
// pictures. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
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
import { CoordinatedWorkspace, CoordinatorApp } from "../../coordinator/contract.ts";
import { TopicKind, TutorApp } from "../../tutor/contract.ts";
import { StudioHome } from "../plugin.ts";
import { card, open, sized, TUTOR } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("What Studio's pages share", 2);
const SHOTS = process.env.PAGES_SHOTS;
const INBOX = `/-/~inbox?app=${CodingApp}`;
const ROW = "[data-coding-inbox-row]";

const PAGES = [
	["Inbox", INBOX],
	["Tutor", `/?app=${TUTOR}`],
	["Plugins", "/?app=pi.chrome.plugins"],
] as const;

/** Where the words of an element are drawn, not its box. */
const WORDS = `(element) => {
	const range = document.createRange();
	range.selectNodeContents(element);
	const { left, right, top, bottom } = range.getBoundingClientRect();
	return { left, right, middle: (top + bottom) / 2 };
}`;

/** A Pi whose agent has two questions open, one of them with a long name of its own. */
async function asked(viewport: Viewport) {
	const { page, say } = await open(viewport);
	const { browser, server } = page;
	const session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const ask = (question: string) =>
			`await tools.pi__things__workspace__ask(${JSON.stringify({ question, choices: ["Yes", "No"] })});`;
		const code = [ask("May I go on?"), ask("Which region should the new cluster start in?")].join(" ");
		const script = [callAnswer("codemode", { code }), "I asked."];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, name: "Asker", script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: page.as.person } as const;
		const made = { workspace: pi, name: "Plan the second cluster", input: { model }, by };
		return (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace;
	}, context);
	await page.open(`/at/w/${session}?app=${CodingApp}`);
	await say("Ask me");
	await browser.wait(`document.querySelector("[data-transcript]")?.textContent.includes("I asked.")`);
	return { page, session };
}

/** The Inbox's own edges, once it has as many rows. */
async function edges(page: OpenedPage, rows: number) {
	await page.browser.wait(`document.querySelectorAll('${ROW}').length === ${rows}`);
	return page.browser.evaluate<{
		title: number;
		tab: number | null;
		icons: number[];
		ends: number[];
		box: string[];
		wide: boolean;
		cut: string[];
	}>(`(() => {
		const words = ${WORDS};
		const list = document.querySelector("[data-coding-inbox-list] > ul");
		return {
			title: words([...document.querySelectorAll("[data-title-bar-title] h1 > span, [data-coding-inbox] h2")].find((each) => each.checkVisibility())).left,
			tab: document.querySelector('[data-coding-inbox] [role="tab"]') === null ? null
				: words(document.querySelector('[data-coding-inbox] [role="tab"]')).left,
			icons: [...list.querySelectorAll("[data-coding-inbox-icon] svg")].map((each) => each.getBoundingClientRect().left),
			ends: [...list.querySelectorAll("time")].map((each) => words(each).right),
			box: [getComputedStyle(list).backgroundColor, getComputedStyle(list).borderTopWidth],
			// Where it comes from shows whole beside the name, or lies under it out of sight.
			cut: [...list.querySelectorAll('[class*="_inbox_path"]')].filter((each) => {
				const [line, at] = [each.parentElement.getBoundingClientRect(), each.getBoundingClientRect()];
				return at.top < line.bottom - 1 && (at.right > line.right + 1 || each.scrollWidth > each.clientWidth + 1);
			}).map((each) => each.textContent),
			wide: [...document.querySelectorAll("*")].some((each) =>
				/auto|scroll/.test(getComputedStyle(each).overflowX) && each.contains(list) && each.scrollWidth > each.clientWidth),
		};
	})()`);
}

async function shoot(page: OpenedPage, name: string) {
	if (SHOTS === undefined) return;
	for (const scheme of ["dark", "light"] as const) {
		await page.browser.colorScheme(scheme);
		await new Promise((done) => setTimeout(done, 400));
		await page.browser.screenshot(`${SHOTS}/${name}-${scheme}.png`);
	}
}

for (const viewport of [PHONE, DESKTOP])
	it(
		`names every page alike and lists the Inbox as other lists, on ${sized(viewport)}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const { page, session } = await asked(viewport);
			const { browser } = page;
			try {
				const titles = [];
				for (const [name, address] of PAGES) {
					await page.open(address);
					// A phone has it in the page's own bar, and nowhere else.
					const within = viewport === PHONE ? "[data-title-bar-title]" : "main";
					const title = `[...document.querySelectorAll("${within} :is(h1, h2)")].find((each) => each.textContent === "${name}")`;
					await browser.wait(
						`${title} !== undefined && document.getAnimations().every((each) => each.playState !== "running" || each.effect.getTiming().iterations === Infinity)`,
					);
					titles.push(
						await browser.evaluate(`(() => {
						const title = ${title};
						const { left, middle } = (${WORDS})(title);
						const { fontSize, fontWeight } = getComputedStyle(title);
						return { left, middle: Math.round(middle), fontSize, fontWeight };
					})()`),
					);
					await shoot(page, `${name}-${sized(viewport).slice(2)}`);
				}
				if (viewport === PHONE)
					assert.equal(
						await browser.evaluate(
							`[...document.querySelectorAll("main :is(h1, h2)")].some((each) => each.checkVisibility() && each.textContent === "Plugins")`,
						),
						false,
						"its name once",
					);
				for (const [at, title] of titles.entries()) assert.deepEqual(title, titles[0], PAGES[at]?.[0]);

				// Home has whoever asks among those that need the person, by what it asks.
				await page.open(`/?app=${StudioHome}`);
				const asks = `document.querySelector('${card(session)}')`;
				await browser.wait(`${asks}?.querySelector('[data-mood="wants"]') != null`);
				assert.match(await browser.evaluate<string>(`${asks}.textContent`), /Which region|May I go on/);
				assert.equal(
					await browser.evaluate(`${asks}.closest("section").querySelector("h2").textContent`),
					"Needs you",
				);
				await shoot(page, `Home-${sized(viewport).slice(2)}`);

				await page.open(INBOX);
				const waiting = await edges(page, 2);
				assert.deepEqual(waiting.box, ["rgba(0, 0, 0, 0)", "0px"], "no box");
				for (const icon of waiting.icons)
					assert.ok(Math.abs(icon - waiting.title) <= 2, `${icon} at ${waiting.title}`);
				assert.equal(new Set(waiting.ends).size, 1, "the times end in one column");
				assert.equal(waiting.wide, false, "nothing to scroll sideways");
				assert.deepEqual(waiting.cut, [], "no half a project's name");
				const name = `document.querySelector("[data-coding-inbox-title]")`;
				assert.ok(await browser.evaluate(`(${WORDS})(${name}).right <= ${name}.getBoundingClientRect().right + 1`));

				// One answered: the lists have names now, which stand under the title.
				await browser.click(ROW);
				const decline = `[...document.querySelectorAll('[data-coding-inbox-detail] button')].find((each) => each.textContent === "Decline")`;
				await browser.wait(`${decline} !== undefined`);
				await browser.evaluate(`${decline}.click()`);
				await browser.wait(`document.querySelectorAll('[data-coding-inbox] [role="tab"]').length === 2`);
				await page.open(INBOX);
				const one = await edges(page, 1);
				assert.equal(one.tab, one.title);
				await browser.click('[data-coding-inbox] [role="tab"]:nth-of-type(2)');
				await browser.wait(`document.querySelector('${ROW}')?.textContent.includes("You declined")`);
				const past = await edges(page, 1);
				assert.deepEqual([past.icons, past.box, past.wide], [one.icons, one.box, false]);
				await shoot(page, `History-${sized(viewport).slice(2)}`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		},
	);

/** Our apps that open with a list: its address, a row of it, and the row's sign, name and time. */
const LISTS = [
	["Tutor", `/?app=${TutorApp}`, "[data-tutor-topic]"],
	["Coordinator", `/?app=${CoordinatorApp}`, "[data-coordinator-place]"],
] as const;

for (const viewport of [PHONE, DESKTOP])
	it(`lays out the lists of our apps alike, on ${sized(viewport)}`, { skip: BROWSER_SKIP }, async () => {
		const { page, made } = await open(viewport, [fileURLToPath(new URL("../../coordinator/", import.meta.url))]);
		const { browser, server } = page;
		try {
			await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				const pi = await things.pi({}, ctx);
				await makeWorkspace(
					things,
					CoordinatedWorkspace,
					{ workspace: pi, name: "Corner Café", input: {}, by },
					ctx,
				);
				await makeThing(things, TopicKind, { workspace: made.tutor, name: "Rust", input: {}, by }, ctx);
			}, context);
			const laid = [];
			for (const [name, address, row] of LISTS) {
				await page.open(address);
				await browser.wait(`document.querySelector('${row}')?.lastElementChild.textContent === "now"`);
				await shoot(page, `List-${name}-${sized(viewport).slice(2)}`);
				laid.push(
					await browser.evaluate(`(() => {
						const words = ${WORDS};
						const row = document.querySelector('${row}');
						const title = document.querySelector("[data-title-bar-title] h1, main h1");
						const box = (element) => {
							const { left, right, top, width, height } = element.getBoundingClientRect();
							return { left, right, top, width, height };
						};
						const names = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
						return {
							title: { left: words(title).left, middle: words(title).middle },
							button: { ...box(document.querySelector("[data-page-act]")), left: 0, width: 0 },
							row: box(row),
							sign: box(row.querySelector("svg").parentElement),
							name: words(names.nextNode()).left,
							time: words(row.lastElementChild).right,
						};
					})()`),
				);
			}
			assert.deepEqual(laid[1], laid[0]);

			// The browser's own bar goes on with the ground, whatever the theme.
			for (const scheme of ["dark", "light"] as const) {
				await browser.colorScheme(scheme);
				await browser.wait(
					`document.querySelector('meta[name="theme-color"]').content === getComputedStyle(document.body).backgroundColor`,
				);
			}
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

for (const viewport of [PHONE, DESKTOP])
	it(
		`keeps a setting's value whole and clear of its menu, on ${sized(viewport)}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const { page } = await open(viewport);
			const { browser, server } = page;
			try {
				const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				// Two of a kind fold into one row, which opens to a row for each, its kind beside its name.
				for (const name of ["First", "Second"])
					await testModelProvider(server, { workspace: pi, by: page.as, name, script: [] }, context);
				await page.open(`/at/w/${pi}/-/~settings?app=${CodingApp}`);
				const fold = `[...document.querySelectorAll('[class*="_rows_row"]')].find((each) => each.textContent.startsWith("Model provider"))`;
				await browser.wait(`${fold} !== undefined`);
				await browser.evaluate(`${fold}.click()`);
				await browser.wait(`document.querySelectorAll("[data-things-kind-item][data-more]").length >= 2`);
				await shoot(page, `Settings-${sized(viewport).slice(2)}`);
				const met = await browser.evaluate(`(() => {
				const words = ${WORDS};
				return [...document.querySelectorAll("[data-things-kind-item][data-more]")].filter((each) =>
					words(each.querySelector('[class*="_rows_end"]')).right > each.nextElementSibling.querySelector("svg").getBoundingClientRect().left);
			})().length`);
				assert.equal(met, 0, "a value under its menu");
				// What does something is ink, what leads away is blue.
				const inks = await browser.evaluate<string[]>(
					`[document.querySelector("[data-things-new-here]"), ${fold}].map((each) => getComputedStyle(each).color)`,
				);
				assert.equal(inks[0], inks[1]);

				await page.open("/-/plugin/pi.control?app=pi.chrome.plugins");
				await browser.wait(`document.querySelector('[data-chrome-plugin-text="readme"] h1') !== null`);
				const said = await browser.evaluate<{ name: number; what: number; again: number }>(`(() => {
				const [name, what] = document.querySelector('[class*="_plugins_page_headText"]').children;
				return {
					name: name.getBoundingClientRect().bottom,
					what: what.getBoundingClientRect().top,
					again: document.querySelector('[data-chrome-plugin-text="readme"] h1').getBoundingClientRect().height,
				};
			})()`);
				assert.ok(said.what >= said.name, "what it is stands under its name");
				assert.equal(said.again, 0, "its name stands there once");
				await shoot(page, `Plugin-${sized(viewport).slice(2)}`);

				await page.open(`/?app=${CodingApp}&modal=pi.chrome.me/preferences`);
				await browser.wait(`document.querySelector('[data-preference-choice="pi.transcript.detail"]') !== null`);
				const whole = `[...document.querySelectorAll('[data-preference-choice] [class*="_rows_value"]')].every((each) => each.scrollWidth <= each.clientWidth)`;
				assert.ok(await browser.evaluate(whole), "each value whole");
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		},
	);

it("writes on a red button what can be read, in light and dark", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(PHONE);
	const { browser } = page;
	try {
		await page.open("/?app=pi.chrome.plugins");
		await browser.wait(
			`document.querySelector('[class*="button-module_root"][data-hierarchy="secondary"]') !== null`,
		);
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			const contrast = await browser.evaluate<number>(`(async () => {
				const button = document.querySelector('[class*="button-module_root"][data-hierarchy="secondary"]').cloneNode(true);
				button.dataset.hierarchy = "primary";
				button.dataset.semantic = "negative";
				button.style.transition = "none";
				document.body.append(button);
				await new Promise(requestAnimationFrame);
				const paint = document.createElement("canvas").getContext("2d");
				const light = (colour) => {
					paint.fillStyle = colour;
					paint.fillRect(0, 0, 1, 1);
					const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((each) => {
						const part = each / 255;
						return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
					});
					return 0.2126 * r + 0.7152 * g + 0.0722 * b;
				};
				const fill = getComputedStyle(button).getPropertyValue("--semantic-color-background-fill-primary-negative");
				const [low, high] = [light(getComputedStyle(button).color), light(fill)].sort((a, b) => a - b);
				button.remove();
				return (high + 0.05) / (low + 0.05);
			})()`);
			assert.ok(contrast >= 4.5, `${contrast.toFixed(2)} to 1 in ${scheme}`);
		}
	} finally {
		await page.close(context);
	}
});

it("starts the sidebar at the top from its first moment, hidden or not", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(DESKTOP);
	const { browser } = page;
	// Before Pi has measured what else stands in the title bar its mark for a free row isn't there: as while a page loads.
	const early = (what: string) => `(() => {
		const sidebar = document.querySelector("[data-coding-sidebar]");
		sidebar.removeAttribute("data-row-free");
		return Math.round(sidebar.querySelector('${what}').getBoundingClientRect().top);
	})()`;
	try {
		await page.open(`/at/w/${made.asks}?app=${CodingApp}`);
		const [row, creature] = ["[data-coding-row]", "[data-studio-slim-session]"];
		for (const first of [row, creature]) {
			await browser.wait(`document.querySelector('[data-coding-sidebar][data-row-free] ${first}') !== null`);
			const top = await browser.evaluate(
				`Math.round(document.querySelector('${first}').getBoundingClientRect().top)`,
			);
			assert.equal(await browser.evaluate(early(first)), top, first);
			if (first === row) await browser.click("[data-coding-rail-collapse]");
		}
	} finally {
		await page.close(context);
	}
});

it("keeps all of the bar in a turned phone's window and in a tablet's", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(DESKTOP);
	const { browser } = page;
	try {
		// Another session waits meanwhile, so the bar has the most to hold.
		await page.open(`/at/w/${made.quiet}?app=${CodingApp}`);
		await browser.wait(`document.querySelector("[data-studio-needs]") !== null`);
		for (const width of [768, 932, 1024, 1180]) {
			await browser.size({ width, height: 420, phone: false });
			await browser.wait(`document.querySelector("[data-studio-apps]") !== null`);
			const ends =
				await browser.evaluate<number>(`Math.max(...[...document.querySelectorAll("[data-frame] > header :is(a, button)")]
				.map((each) => each.getBoundingClientRect().right))`);
			assert.ok(ends <= width, `${ends} in ${width}`);
		}
	} finally {
		await page.close(context);
	}
});

it("brings in sight what a press unfolds at the foot of the sidebar", { skip: BROWSER_SKIP }, async () => {
	const { page, made } = await open(PHONE);
	const { browser } = page;
	const fold = "[data-coding-drawer] [data-coding-fold]";
	const press = async (from: string, to: string) => {
		await browser.click(`${fold}[aria-expanded="${from}"]`);
		await browser.wait(`document.querySelector('${fold}[aria-expanded="${to}"]') !== null`);
	};
	try {
		await page.open(`/at/w/${made.asks}?app=${CodingApp}`);
		// Low, so that they come under the edge, with room for the three rows between the two bars.
		await browser.size({ ...PHONE, height: 290 });
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`document.querySelector("${fold}") !== null`);
		await press("true", "false");
		await press("false", "true");
		await browser.wait(`(() => {
			const rows = ["${made.asks}", "${made.applies}"].map((id) =>
				document.querySelector('[data-coding-drawer] [data-coding-row="' + id + '"]')?.getBoundingClientRect());
			const list = document.querySelector("[data-coding-drawer] [data-coding-rail-scroll]").getBoundingClientRect();
			return rows.every((row) => row !== undefined && row.bottom <= list.bottom && row.top >= list.top);
		})()`);
	} finally {
		await page.close(context);
	}
});

run();
