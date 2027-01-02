// What can be done with a session from its own name, as a person does it: put away and brought back, renamed, pinned, and all
// else Pi's menu of its row has, other plugins' among them. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN;
// STUDIO_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it as each } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { named, open, shows, sized } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("A session's own name", 4);
const at = (name: string) => fileURLToPath(new URL(`../../${name}/`, import.meta.url));
const there = (selector: string) => `(document.querySelector(${JSON.stringify(selector)}) !== null)`;
const act = (id: string) => `[data-studio-act="${id}"]`;
const acts = (within: string) =>
	`[...document.querySelectorAll(${JSON.stringify(`${within} [data-studio-act]`)})].map((one) => one.textContent)`;
const ROW = "[data-studio-acts]";

async function walk(
	viewport: Viewport,
	go: (page: OpenedPage, made: Awaited<ReturnType<typeof open>>["made"]) => Promise<void>,
) {
	const { page, made } = await open(viewport, [at("notify")]);
	try {
		await named(page, "Add Apple Pay");
		await go(page, made);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** The colours of the signs in `within`, each once, but of what deletes. */
const signs = (within: string) =>
	`[...new Set([...document.querySelectorAll(${JSON.stringify(`${within} [data-studio-act]:not([data-studio-act="pi.coding.remove"]) svg`)})].map((sign) => getComputedStyle(sign).color))]`;

const shoot = async ({ browser }: OpenedPage, name: string) => {
	const folder = process.env.STUDIO_SHOTS;
	if (folder === undefined) return;
	await new Promise((done) => setTimeout(done, 700));
	await browser.screenshot(join(folder, `acts-${name}.png`));
};
/** Whether Back leads to `session`. (Forward is the sheet that was closed, which Pi passes by.) */
const leads = (session: string) =>
	`navigation.entries().some(({ url, index }) => index <= navigation.currentEntry.index && url?.includes("${session}"))`;
/** A sheet has come to its end, or gone. */
const STILL = `!document.getAnimations().some((each) => each.playState === "running" && each.effect?.target?.closest?.('[role="dialog"], [role="menu"]'))`;
/** The press on the name, and `first` there to press. */
const press = async ({ browser }: OpenedPage, viewport: Viewport, first: string) => {
	const name = viewport.phone ? "[data-studio-title]" : "[data-studio-name-menu]";
	await browser.wait(there(name));
	await browser.click(name);
	await browser.wait(there(first));
	await browser.settled(first);
	await browser.wait(STILL);
};

for (const viewport of [PHONE, DESKTOP]) {
	const on = sized(viewport);
	const size = viewport.phone ? "phone" : "desktop";

	it(`puts it away in one press and brings it back, on ${on}`, { skip: BROWSER_SKIP }, () =>
		walk(viewport, async (page, made) => {
			const { browser } = page;
			await press(page, viewport, act("pi.coding.archive"));
			await shoot(page, `${size}-name`);
			await browser.click(act("pi.coding.archive"));
			await browser.wait(there("[data-tung-done-undo]"));
			// At the place it was in, and Back doesn't lead to a session that is away.
			await browser.wait(`!location.pathname.includes("${made.asks}")`);
			await browser.wait(
				`!${there(`[data-coding-session="${made.asks}"]`)} && !${there("[data-things-row-sheet]")}`,
			);
			assert.equal(await browser.evaluate(leads(made.asks)), false);
			assert.match(
				await browser.evaluate(`document.querySelector("[data-tung-done]").textContent`),
				/^Archived\s*Undo$/,
			);
			// Beside the bar's own signs and over none of its words; what can be pressed is told from what is only said.
			type Note = { off: number; name: string; inks: string[]; ends: number[]; middles: number[]; high: number };
			await browser.wait(`document.querySelector("[data-tung-done]").getAnimations().length === 0`);
			const note = await browser.evaluate<Note>(`(() => {
				const box = (at) => document.querySelector(at).getBoundingClientRect();
				const middle = ({ top, bottom }) => (top + bottom) / 2;
				const [words, undo] = document.querySelectorAll("[data-tung-done] > *");
				const pill = box("[data-tung-done]");
				const textOf = (one) => { const range = document.createRange(); const text = document.createTreeWalker(one, NodeFilter.SHOW_TEXT).nextNode(); range.selectNode(text); return range.getBoundingClientRect(); };
				const [said, back, sign] = [textOf(words), textOf(undo), undo.querySelector("svg").getBoundingClientRect()];
				const title = document.querySelector('[data-title-bar-slot="title"]');
				return {
					off: middle(box("[data-tung-done]")) - middle(box("[data-title-bar]")),
					name: title === null ? "" : getComputedStyle(title).visibility,
					inks: [words, undo].map((one) => getComputedStyle(one).color + getComputedStyle(one).fontWeight),
					ends: [said.left - pill.left, pill.right - back.right, undo.getBoundingClientRect().left - said.right, sign.left - undo.getBoundingClientRect().left, back.left - sign.right],
					middles: [said, back, sign].map((one) => middle(one) - middle(pill)),
					high: pill.height,
				};
			})()`);
			if (viewport.phone) {
				assert.ok(Math.abs(note.off) < 0.75, `the note is ${note.off} off the bar's middle`);
				assert.equal(note.name, "hidden");
			}
			assert.notEqual(note.inks[0], note.inks[1]);
			assert.equal(note.high, 44);
			assert.deepEqual(note.ends.map(Math.round), [20, 20, 16, 16, 6]);
			for (const middle of note.middles) assert.ok(Math.abs(middle) <= 0.5, `${note.middles}`);
			await shoot(page, `${size}-archived`);
			if (viewport.phone) {
				// Over the drawer's own words it gives way, and is back with the rest of its time.
				const seen = `getComputedStyle(document.querySelector("[data-tung-done]")).visibility`;
				await browser.click("[data-coding-rail-open]");
				await browser.wait(`${there("[data-coding-drawer]")} && ${seen} === "hidden"`);
				await browser.back();
				await browser.wait(`!${there("[data-coding-drawer]")} && ${seen} === "visible"`);
			}
			assert.equal(await browser.evaluate(there(`[data-coding-row="${made.asks}"]`)), false);
			await browser.click("[data-tung-done-undo]");
			await shows(page, made.asks);
			await named(page, "Add Apple Pay");
		}),
	);

	it(`renames it, in the bar and in the sidebar, on ${on}`, { skip: BROWSER_SKIP }, () =>
		walk(viewport, async (page, made) => {
			const { browser } = page;
			await press(page, viewport, act("pi.coding.rename"));
			await browser.click(act("pi.coding.rename"));
			await browser.wait(
				`document.activeElement?.matches("[data-things-row-rename], [data-studio-rename]") === true`,
			);
			await shoot(page, `${size}-rename`);
			await browser.evaluate("document.activeElement.select()");
			await browser.call("Input.insertText", { text: "Pay with a wallet" });
			await browser.evaluate("document.activeElement.blur()");
			await named(page, "Pay with a wallet");
			await browser.wait(
				`document.querySelector('[data-coding-row="${made.asks}"]')?.textContent.includes("Pay with a wallet") === true`,
			);
		}),
	);

	it(`has all its row's menu has, and asks before it deletes, on ${on}`, { skip: BROWSER_SKIP }, () =>
		walk(viewport, async (page, made) => {
			const { browser } = page;
			// What the sidebar offers, as Pi draws it there.
			const row = `document.querySelector('[data-coding-row="${made.asks}"]')`;
			const menu = `[...document.querySelectorAll("[data-coding-action]")].map((item) => item.textContent)`;
			await browser.wait(`${row} !== null`);
			if (viewport.phone) {
				await browser.click("[data-coding-rail-open]");
				await browser.settled(`[data-coding-row="${made.asks}"]`);
				await browser.evaluate(
					`${row}.closest("li, [data-coding-item]").querySelector("[data-coding-more]").click()`,
				);
			} else
				await browser.evaluate(
					`${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 200 }))`,
				);
			await browser.wait(`${menu}.length > 4`);
			const offered = await browser.evaluate<string[]>(menu);
			assert.ok(offered.includes("Mute notifications") && offered.includes("Delete…"), offered.join());
			if (viewport.phone) await browser.evaluate("history.back()");
			else
				await browser.call("Input.dispatchKeyEvent", {
					type: "keyDown",
					key: "Escape",
					code: "Escape",
					windowsVirtualKeyCode: 27,
				});
			await browser.wait(`${menu}.length === 0`);
			await browser.wait(STILL);
			await named(page, "Add Apple Pay");

			if (viewport.phone) {
				await press(page, viewport, act("more"));
				const few = await browser.evaluate<string[]>(acts(ROW));
				assert.deepEqual(few, ["Archive", "Rename", "Pin", "More"]);
				const grey = await browser.evaluate<string[]>(signs(ROW));
				assert.equal(grey.length, 1);
				await browser.click(act("more"));
				await browser.wait(there("[data-studio-more-acts]"));
				assert.deepEqual(await browser.evaluate(signs("[data-studio-more-acts]")), grey);
				await shoot(page, "phone-more");
				const rest = await browser.evaluate<string[]>(acts("[data-studio-more-acts]"));
				assert.deepEqual([...few.slice(0, -1), ...rest].toSorted(), offered.toSorted());
				assert.equal(rest.at(-1), "Delete…");
			} else {
				await press(page, viewport, act("pi.coding.remove"));
				assert.deepEqual(await browser.evaluate(acts('[role="menu"]')), offered);
			}
			await browser.wait(STILL);
			await browser.settled(act("pi.coding.remove"));
			await browser.click(act("pi.coding.remove"));
			await browser.wait(there("[data-studio-remove]"));
			await browser.settled("[data-studio-remove]");
			await shoot(page, `${size}-delete`);
			await browser.click("[data-things-confirm-cancel]");
			await browser.wait(`!${there("[data-studio-remove]")}`);
			await named(page, "Add Apple Pay");
			// And does, once it is said.
			await press(page, viewport, act(viewport.phone ? "more" : "pi.coding.remove"));
			if (viewport.phone) await browser.click(act("more"));
			await browser.wait(there(act("pi.coding.remove")));
			await browser.wait(STILL);
			await browser.settled(act("pi.coding.remove"));
			await browser.click(act("pi.coding.remove"));
			await browser.wait(there("[data-things-confirm-go]"));
			await browser.settled("[data-things-confirm-go]");
			await browser.click("[data-things-confirm-go]");
			await browser.wait(`!location.pathname.includes("${made.asks}")`);
			await browser.wait(`!${there(`[data-coding-row="${made.asks}"]`)}`);
			assert.equal(await browser.evaluate(leads(made.asks)), false);
		}),
	);
}

it("pins it where it is pressed", { skip: BROWSER_SKIP }, () =>
	walk(PHONE, async (page, made) => {
		const { browser } = page;
		await press(page, PHONE, act("pi.coding.pin"));
		await browser.click(act("pi.coding.pin"));
		await browser.wait(there(act("pi.coding.unpin")));
		await browser.wait(there(`[data-coding-pinned] [data-coding-row="${made.asks}"]`));
		await browser.click(act("pi.coding.unpin"));
		await browser.wait(there(act("pi.coding.pin")));
	}),
);

run();

each("sets the mark Pi's own Pin does", async () => {
	const pins = new URL("../../../node_modules/@earendil-works/pi-roam/plugins/coding/pins.ts", import.meta.url);
	const [, name] = /codingPlugin\.mark\("([^"]+)"/.exec(await readFile(pins, "utf8")) ?? [];
	const ours = await readFile(new URL("../acts.tsx", import.meta.url), "utf8");
	assert.ok(ours.includes(`const PINNED = "pi.coding.${name}";`));
});
