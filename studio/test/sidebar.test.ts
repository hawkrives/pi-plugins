// A row of Coding's sidebar at rest, pointed at and stood on by the keyboard: its lock is about the place and stands after
// its name, and only what is at the row's end gives way to the dots, so nothing else moves and there is no hole beside
// them. SIDEBAR_SHOTS=<folder> keeps pictures. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { BROWSER_SKIP, callAnswer, DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type HomeWorld, homeWorld } from "./home-world.ts";
import { together } from "./together.ts";

const { it, run } = together("The sidebar's rows", 2);
const LONG = "The storefront with a name far too long for any sidebar";
const row = (id: string) => `[data-coding-row="${id}"]`;

/** Where a row's parts are drawn: its name's words, its lock, what it says at its end and its button there. */
type Row = {
	readonly name: { readonly left: number; readonly right: number; readonly cut: boolean };
	readonly lock: { readonly left: number; readonly right: number } | null;
	readonly said: { readonly left: number; readonly right: number } | null;
	readonly button: { readonly left: number; readonly right: number } | null;
	readonly right: number;
};
const partsOf = ({ browser }: HomeWorld, id: string) =>
	browser.evaluate<Row>(`(() => {
		const link = document.querySelector('${row(id)}');
		const line = link.closest("[class*='_rail_line']");
		const seen = (each) => each.checkVisibility({ opacityProperty: true, visibilityProperty: true });
		const box = (list) => {
			const boxes = list.filter(seen).map((each) => each.getBoundingClientRect()).filter((each) => each.width > 0);
			return boxes.length === 0 ? null
				: { left: Math.min(...boxes.map((each) => each.left)), right: Math.max(...boxes.map((each) => each.right)) };
		};
		const name = line.querySelector("[data-coding-row-name]");
		const { left, right } = name.getBoundingClientRect();
		const end = line.querySelector("[class*='_rail_cell']");
		return {
			name: { left, right, cut: name.scrollWidth > name.clientWidth },
			lock: box([...line.querySelectorAll("[data-coding-access]")]),
			said: box([...end.querySelectorAll("[data-studio-creature], [data-coding-session-time]")]),
			button: box([...end.querySelectorAll("button svg")]),
			right: line.getBoundingClientRect().right,
		};
	})()`);

/** Once nothing moves any more, but what turns for as long as something works. */
const still = ({ browser }: HomeWorld) =>
	browser.wait(
		`document.getAnimations().every((each) => each.playState !== "running" || each.effect.getComputedTiming().endTime === Infinity)`,
	);

/** A project for each kind of row, folded, and a session behind a lock. */
async function rows(viewport: Viewport) {
	const world = await homeWorld({ viewport, beside: [] });
	const { model, project, session, say, server, page, browser } = world;
	const works = await model("Works", [callAnswer("bash", { command: "sleep 600" }), "Done."]);
	const lock = (workspace: WorkspaceId) =>
		server.host.root(async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace }), "share");
			assert.ok(share);
			await share.setPrivate({ private: true }, ctx);
		}, context);
	const place = async (name: string, awake: number, locked: boolean) => {
		const made = await project(name, works);
		for (let nth = 1; nth <= awake; nth++) await say(await session(`${name} ${nth}`, 0, works, made), "Begin");
		if (locked) await lock(made);
		return made;
	};
	const places = {
		three: await place("bakery", 3, true),
		one: await place("bookshop", 1, true),
		none: await place("garden", 0, true),
		many: await place(`${LONG}, many`, 4, true),
		long: await place(LONG, 0, true),
		plain: await place(`${LONG}, open to all`, 0, false),
		open: await place("open-house", 1, false),
	};
	const secret = await session(`${LONG}, a session`, 5 * 60_000, works);
	await lock(secret);
	await page.open(`/?app=${CodingApp}`);
	return { world, places, secret, all: { ...places, secret }, browser };
}

/** The pointer goes to `x`, `y`; over nothing that answers it at 640, 5. */
const point = ({ browser }: HomeWorld, x: number, y: number) =>
	browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });

async function shoot(world: HomeWorld, name: string) {
	if (process.env.SIDEBAR_SHOTS === undefined) return;
	const { browser } = world;
	for (const scheme of ["dark", "light"] as const) {
		await browser.colorScheme(scheme);
		await new Promise((done) => setTimeout(done, 400));
		const shot = (await browser.call("Page.captureScreenshot", {
			format: "png",
			clip: { x: 0, y: 40, width: 390, height: 460, scale: 2 },
		})) as { readonly data: string };
		await writeFile(join(process.env.SIDEBAR_SHOTS, `${name}-${scheme}.png`), shot.data, "base64");
	}
}

/** `id`'s row at rest, pointed at and stood on: the same but for its end, which gives way to its button. */
async function givesWay(world: HomeWorld, id: string, what: string) {
	const { browser } = world;
	await point(world, 640, 5);
	await still(world);
	const rest = await partsOf(world, id);
	assert.equal(rest.button, null, `${what}: no button at rest`);
	if (rest.lock !== null) {
		const gap = rest.lock.left - rest.name.right;
		assert.ok(gap >= 4 && gap <= 10, `${what}: the lock ${gap} after the name`);
	}
	const ends = (rest.said?.left ?? rest.right) - (rest.lock?.right ?? rest.name.right);
	assert.ok(ends >= 4, `${what}: ${ends} before the row's end`);
	const same = async (how: string) => {
		await still(world);
		const now = await partsOf(world, id);
		assert.deepEqual([now.name, now.lock], [rest.name, rest.lock], `${what}, ${how}: nothing moves`);
		assert.equal(now.said, null, `${what}, ${how}: its end gives way`);
		assert.ok(now.button !== null && now.right - now.button.right <= 12, `${what}, ${how}: its button at its end`);
		assert.ok(now.button.left >= (now.lock?.right ?? now.name.right) + 4, `${what}, ${how}: clear of the button`);
	};
	const box = await browser.box(row(id));
	await point(world, box.x + 40, box.y + box.height / 2);
	await same("pointed at");
	await point(world, 640, 5);
	await browser.evaluate(`document.querySelector('${row(id)}').focus({ focusVisible: true })`);
	await same("stood on");
	await browser.evaluate("document.activeElement.blur()");
	return rest;
}

it("keeps a row as it is but for its end, which gives way to the dots", { skip: BROWSER_SKIP }, async () => {
	const { world, places, secret, all, browser } = await rows(DESKTOP);
	try {
		for (const id of Object.values(all)) await browser.wait(`document.querySelector('${row(id)}') !== null`);
		const inside = (id: string) =>
			`document.querySelector('${row(id)}').closest("[class*='_rail_line']").querySelectorAll("[class*='_rail_cell'] [data-studio-creature]").length`;
		for (const [id, count] of [
			[places.three, 3],
			[places.one, 1],
			[places.none, 0],
			[places.many, 3],
			[places.open, 1],
		] as const)
			await browser.wait(`${inside(id)} === ${count}`);
		await point(world, 640, 5);
		await still(world);
		await shoot(world, "rest");
		const box = await browser.box(row(places.three));
		await point(world, box.x + 40, box.y + box.height / 2);
		await shoot(world, "pointed");
		const long = [secret, places.many, places.long, places.plain];
		for (const [what, id] of Object.entries(all)) {
			const { lock, name } = await givesWay(world, id, what);
			assert.equal(lock === null, id === places.open || id === places.plain, `${what}: its lock`);
			assert.equal(name.cut, long.includes(id), `${what}: a long name is cut`);
		}

		// Chosen, and with what is in it.
		await browser.click(`${row(places.three)} [data-coding-row-name]`);
		await browser.wait(`document.querySelector('${row(places.three)}[data-active]') !== null`);
		await browser.wait(`${inside(places.three)} === 0`);
		await givesWay(world, places.three, "chosen and open");
		await browser.click(`[data-coding-fold="${places.three}"]`);
		await browser.wait(`${inside(places.three)} === 3`);
		await givesWay(world, places.three, "chosen");

		// As narrow as it goes.
		const edge = await browser.box("[data-coding-splitter]");
		const mouse = (type: string, x: number) =>
			browser.call("Input.dispatchMouseEvent", { type, x, y: 600, button: "left", buttons: 1, clickCount: 1 });
		await mouse("mousePressed", edge.x + edge.width / 2);
		for (let x = edge.x; x > 215; x -= 10) await mouse("mouseMoved", x);
		await mouse("mouseReleased", 215);
		await browser.wait(
			`document.querySelector("[data-coding-splitter]").getBoundingClientRect().left < ${edge.x - 10}`,
		);
		for (const what of ["three", "many", "long", "secret"] as const)
			await givesWay(world, all[what], `narrow, ${what}`);
		await shoot(world, "narrow");
		assert.deepEqual(browser.errors, []);
	} finally {
		await world.close();
	}
});

it("keeps a phone's rows as they were, with their lock before the dots", { skip: BROWSER_SKIP }, async () => {
	const { world, places, secret, browser } = await rows(PHONE);
	try {
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`document.querySelector('${row(places.three)}') !== null`);
		await still(world);
		await shoot(world, "phone");
		const { lock, said, button, right } = await partsOf(world, places.three);
		assert.ok(lock !== null && said !== null);
		assert.equal(button, null, "the dots stand after the row's end");
		assert.ok(said.left - lock.right <= 10 && right - said.right <= 60, JSON.stringify({ lock, said, right }));

		// With everything shown a session opens in the list: its fold stands before its creature, and a press opens it.
		await browser.click('[data-coding-things-switch="content"]');
		await browser.wait(`document.querySelector('[data-coding-things-switch="all"]') !== null`);
		const fold = `[data-coding-fold="${secret}"]`;
		await browser.wait(`document.querySelector('${fold}') !== null`);
		await still(world);
		const [sign, creature] = [
			await browser.box(`${fold} > [class*='_rail_chevron'] > svg`),
			await browser.box(`${fold} [data-studio-creature]`),
		];
		assert.ok(
			sign.width > 0 && sign.x >= 0 && sign.x + sign.width <= creature.x + 2,
			JSON.stringify({ sign, creature }),
		);
		await shoot(world, "phone-everything");
		await browser.click(fold);
		await browser.wait(`document.querySelector('${fold}[aria-expanded="true"]') !== null`);
		await still(world);
		await shoot(world, "phone-opened");
	} finally {
		await world.close();
	}
});

run();
