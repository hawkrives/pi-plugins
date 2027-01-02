// Home with something of every app in it, with a little and with nothing, as a person finds it: what is listed, and that
// each row opens where it belongs. HOME_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { TutorApp } from "../../tutor/contract.ts";
import { type HomeWorld, homeWorld, much } from "./home-world.ts";
import { card, sized } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("Home", 2);
const HOME = "[data-studio-home]";
const there = (selector: string) => `(document.querySelector(${JSON.stringify(selector)}) !== null)`;
/** The names under each heading, as they stand. */
const LISTED = `Object.fromEntries([...document.querySelectorAll("${HOME} [data-studio-group]")].map((group) => [group.dataset.studioGroup, [...group.querySelectorAll("[data-studio-name]")].map((name) => name.textContent)]))`;
const listed = ({ browser }: HomeWorld) => browser.evaluate<Record<string, readonly string[]>>(LISTED);
const has = (group: string, name: string) =>
	`(${LISTED}[${JSON.stringify(group)}] ?? []).includes(${JSON.stringify(name)})`;
const HEADINGS = `[...document.querySelectorAll("${HOME} h2")].filter((one) => one.closest("[data-studio-group]")).map((one) => one.textContent)`;
const EDGES = `(() => {
	const words = (one) => { const range = document.createRange(); range.selectNodeContents(one); return range.getBoundingClientRect(); };
	const rows = [...document.querySelectorAll("${HOME} a[data-studio-card]")];
	const foot = document.querySelector("[data-studio-dock]")?.getBoundingClientRect().top ?? innerHeight;
	return {
		edges: {
			signs: rows.map((row) => row.firstElementChild.getBoundingClientRect().left),
			headings: [...document.querySelectorAll("${HOME} section h2")].map((one) => words(one).left),
			times: rows.flatMap((row) => [...row.querySelectorAll("time")].map((one) => words(one).right)),
		},
		heights: rows.map((row) => row.getBoundingClientRect().height),
		seen: rows.filter((row) => row.getBoundingClientRect().bottom <= foot).length,
	};
})()`;
/** Goes home as a person does: by the bar. */
const goHome = async ({ browser }: HomeWorld) => {
	await browser.click('[data-studio-app="tung.studio.home"]');
	await browser.wait(there(`${HOME} [data-studio-group]`));
};

for (const viewport of [DESKTOP, PHONE])
	it(
		`lists what there is of every app, and opens each where it belongs, on ${sized(viewport)}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const world = await homeWorld({ viewport });
			const { browser, page } = world;
			try {
				const made = await much(world);
				await page.open("/");
				await browser.wait(has("needs", "Book the dentist"));
				await browser.wait(has("now", "Order form on the phone"));
				await browser.wait(has("next", "Rust ownership"));
				const all = await listed(world);
				assert.deepEqual(all.needs, ["Book the dentist"]);
				assert.deepEqual([...(all.now ?? [])].sort(), ["Find a cheaper phone plan", "Order form on the phone"]);
				assert.deepEqual(all.next, ["Rust ownership"]);
				assert.deepEqual([...(all.last ?? [])].sort().slice(0, 2), ["Compare standing desks", "Kitchen layout"]);
				assert.equal(all.last?.length, 5);
				assert.deepEqual(await browser.evaluate(HEADINGS), ["Needs you", "Working", "Next", "Earlier"]);
				assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
				// Signs and headings begin where the field does, all rows a height, and the first are there to
				// read without a scroll.
				const { edges, heights, seen } = await browser.evaluate<{
					edges: Readonly<Record<"signs" | "headings" | "times", readonly number[]>>;
					heights: readonly number[];
					seen: number;
				}>(EDGES);
				const field = await browser.box(`${HOME} [data-composer-field]`);
				// A phone has the field's own edge, a wider page the edge of the words in it.
				const inset = viewport === PHONE ? 0 : 17;
				for (const left of [...edges.signs, ...edges.headings])
					assert.ok(Math.abs(left - field.x - inset) <= 1, `${JSON.stringify(edges)} beside ${field.x}`);
				for (const right of edges.times) assert.ok(Math.abs(field.x + field.width - inset - right) <= 1);
				assert.deepEqual([...new Set(heights.map(Math.round))], [viewport === PHONE ? 60 : 52]);
				assert.ok(seen >= 6, `${seen} rows in sight`);
				await world.shot(`much-${sized(viewport).slice(2)}`);

				// More at a press comes at once, though the pointer is still there.
				const more = (count: number) =>
					browser.wait(`document.querySelectorAll('${HOME} [data-studio-group="last"] li').length > ${count}`);
				await browser.evaluate(
					`[...document.querySelectorAll("${HOME} button")].at(-1).setAttribute("data-more", "")`,
				);
				await browser.click("[data-more]");
				const since = Date.now();
				await more(5);
				assert.ok(Date.now() - since < 1000, `more after ${Date.now() - since} ms`);

				const opens = async (name: string, app: string, path: string) => {
					const row = `${HOME} a[href*="${path}"]`;
					const says = `document.querySelector(${JSON.stringify(row)})?.querySelector("[data-studio-name]").textContent`;
					await browser.wait(`${says} === ${JSON.stringify(name)}`);
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: "center" })`,
					);
					await browser.click(row);
					await browser.wait(
						`location.search.includes(${JSON.stringify(app)}) && location.pathname.includes(${JSON.stringify(path)}) && !${there(HOME)}`,
					);
					await goHome(world);
				};
				await opens("Order form on the phone", CodingApp, made.baking);
				await opens("Book the dentist", CodingApp, made.asks);
				await opens("Rust ownership", TutorApp, made.due);
				await opens("Kitchen layout", CodingApp, made.board);
				assert.deepEqual(browser.errors, []);
			} finally {
				await world.close();
			}
		},
	);

it("says nothing where there is nothing, and names no group that is alone", { skip: BROWSER_SKIP }, async () => {
	const world = await homeWorld({ viewport: PHONE });
	const { browser, page } = world;
	const MARK = `(document.querySelector("${HOME} [data-coding-start-composer] h2")?.getBoundingClientRect().height ?? 0)`;
	try {
		await page.open("/?app=tung.studio.home");
		await browser.wait(there(`${HOME} [data-message]`));
		await browser.wait(`${MARK} > 20 && !${there(`${HOME}[data-studio-listed]`)}`);
		assert.equal(await browser.evaluate(there(`${HOME} [data-studio-group]`)), false);
		await world.shot("nothing");

		await world.session("Compare standing desks", 60_000, await world.model("Fine", ["Fine."]));
		await browser.wait(has("last", "Compare standing desks"));
		assert.deepEqual(await browser.evaluate(HEADINGS), []);
		// The question is there for who hears the page, and the field stands near its top.
		assert.equal(
			await browser.evaluate(`document.querySelector("${HOME} h2").textContent`),
			"What do you want to do?",
		);
		assert.ok((await browser.box(`${HOME} [data-composer-field]`)).y < 130);
		await world.shot("little");
		assert.deepEqual(browser.errors, []);
	} finally {
		await world.close();
	}
});

it(
	"moves nothing under a person's hand, and takes no press meant for what stood there",
	{ skip: BROWSER_SKIP },
	async () => {
		const world = await homeWorld({ viewport: DESKTOP, beside: [] });
		const { browser, page } = world;
		try {
			const fine = await world.model("Fine", ["Fine."]);
			const desks = await world.session("Compare standing desks", 60_000, fine);
			await page.open("/");
			await browser.wait(has("last", "Compare standing desks"));
			const { x, y, height } = await browser.box(card(desks));
			const hover = (at: number) =>
				browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 90 + at, y: y + height / 2 });
			await hover(0);
			await world.session("Plan the week in Lisbon", 0, fine);
			for (let at = 0; at < 12; at++) {
				await hover(at);
				await new Promise((resolve) => setTimeout(resolve, 100));
				assert.deepEqual(await listed(world), { last: ["Compare standing desks"] });
			}
			// Pressed in the moment it gives way, it leads nowhere it wasn't meant to.
			await browser.evaluate(`void new MutationObserver((_, watch) => {
			watch.disconnect();
			const under = document.elementFromPoint(${x + 90}, ${y + height / 2});
			window.under = under.closest("a").textContent;
			under.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			under.click();
		}).observe(document.querySelector("${HOME} ul"), { childList: true })`);
			await browser.wait("window.under !== undefined");
			assert.match(await browser.evaluate("window.under"), /^Plan the week/);
			await new Promise((resolve) => setTimeout(resolve, 400));
			assert.ok(await browser.evaluate(there(HOME)));
			await browser.click(card(desks));
			await browser.wait(`location.pathname.includes(${JSON.stringify(desks)})`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await world.close();
		}
	},
);

for (const viewport of [DESKTOP, PHONE])
	it(`leads back to Home by Back from what it opened, on ${sized(viewport)}`, { skip: BROWSER_SKIP }, async () => {
		const world = await homeWorld({ viewport });
		const { browser, page } = world;
		try {
			const made = await much(world);
			await page.open("/");
			await browser.wait(has("last", "Lisbon packing list"));
			for (const path of [made.notes, made.board, made.baking]) {
				const row = `${HOME} a[href*="${path}"]`;
				await browser.wait(there(row));
				await browser.evaluate(
					`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: "center" })`,
				);
				await browser.click(row);
				await browser.wait(`location.pathname.includes(${JSON.stringify(path)}) && !${there(HOME)}`);
				// The bar's Home is there to press, and the browser's (or a phone's) Back leads to Home as well.
				await browser.wait(there('[data-studio-app="tung.studio.home"]'));
				await browser.evaluate("history.back()");
				await browser.wait(there(`${HOME} [data-studio-group]`));
				await browser.evaluate("history.forward()");
				await browser.wait(`location.pathname.includes(${JSON.stringify(path)}) && !${there(HOME)}`);
				await goHome(world);
			}
			assert.deepEqual(browser.errors, []);
		} finally {
			await world.close();
		}
	});

it("opens a thing's place from the bar's path, on a phone", { skip: BROWSER_SKIP }, async () => {
	const world = await homeWorld({ viewport: PHONE, beside: [] });
	const { browser, page } = world;
	try {
		const fine = await world.model("Fine", ["Fine."]);
		const study = await world.session("Kurowire vs Coordinator study", 60_000, fine);
		const doc = await world.thing(DocumentKind, "Kurowire or Coordinator?", study as never);
		await page.open("/");
		const row = `${HOME} a[href*="${doc}"]`;
		await browser.wait(there(row));
		await browser.click(row);
		const place = `[data-studio-place="${study}"]`;
		await browser.wait(there(place));
		assert.equal(
			await browser.evaluate(`document.querySelector(${JSON.stringify(place)}).textContent`),
			"Kurowire vs Coordinator study",
		);
		await browser.click(place);
		await browser.wait(
			`location.pathname.endsWith(${JSON.stringify(study)}) && !location.pathname.includes(${JSON.stringify(doc)})`,
		);
		await browser.wait(
			'document.querySelector("[data-studio-name]")?.textContent === "Kurowire vs Coordinator study"',
		);
		await world.shot("path-place");
		assert.deepEqual(browser.errors, []);
	} finally {
		await world.close();
	}
});

it("has the sessions alone where the other plugins are off", { skip: BROWSER_SKIP }, async () => {
	const world = await homeWorld({ viewport: DESKTOP, beside: [] });
	const { browser, page } = world;
	try {
		const fine = await world.model("Fine", ["Fine."]);
		const project = await world.project("storefront", fine);
		await world.session("Add Apple Pay", 60_000, fine, project);
		await page.open("/");
		await browser.wait(has("last", "Add Apple Pay"));
		assert.deepEqual(await listed(world), { last: ["Add Apple Pay"] });
		assert.deepEqual(browser.errors, []);
	} finally {
		await world.close();
	}
});

run();
