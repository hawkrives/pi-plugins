// What Studio draws in place of Pi's offers all that Pi's does: New's menu with every plugin's kinds, a phone's tabs to
// whoever listens and by keys, and Pi's "Show me around". Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN;
// STUDIO_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { StudioHome } from "../plugin.ts";
import { app, FIELD, isHome, named, open, sized } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("What Studio offers in Pi's place", 4);

/** Another person's plugin: it has Pi offer a board first where a session is begun. */
async function boards(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "studio-boards-"));
	const write = (name: string, text: string) => writeFile(join(folder, name), text);
	const $schema = "https://pi.dev/schemas/pi-roam-plugin.schema.json";
	const about = { name: "test.boards", version: "0.1.0", title: "Boards first", description: "Offers a board." };
	await write("plugin.json", JSON.stringify({ $schema, ...about, requires: ["pi.canvas", "pi.coding"] }));
	await write("package.json", JSON.stringify({ name: "test-boards", version: "0.1.0", type: "module" }));
	await write(
		"web.ts",
		`import { defineFacet, Pi } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { Recommended } from "@earendil-works/pi-roam/v1/web";
export default defineFacet((_host, self) => {
	self.contribute(Recommended, [{ place: Pi, app: CodingApp, kinds: [BoardKind] }]);
});
`,
	);
	await symlink(fileURLToPath(new URL("../../../node_modules", import.meta.url)), join(folder, "node_modules"));
	return folder;
}

const shoot = async (page: OpenedPage, name: string) => {
	const folder = process.env.STUDIO_SHOTS;
	if (folder !== undefined) await page.browser.screenshot(join(folder, `offers-${name}.png`));
};

for (const viewport of [DESKTOP, PHONE])
	it(
		`makes at New whatever any plugin has Pi offer there, on ${sized(viewport)}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const { page } = await open(viewport, [await boards()]);
			const { browser } = page;
			const entries = `[...document.querySelectorAll("[data-coding-new-menu] [data-coding-new-entry]")].map((entry) => entry.dataset.codingNewEntry + ": " + entry.textContent)`;
			try {
				await named(page, "Add Apple Pay");
				if (viewport.phone) await browser.click("[data-coding-rail-open]");
				await browser.wait(`document.querySelector("[data-coding-new-more]") !== null`);
				// Pressed by script: a mouse has it under the pointer alone, and a phone's list is still sliding in.
				await browser.evaluate(`document.querySelector("[data-coding-new-more]").click()`);
				await browser.wait(`${entries}.length === 3`);
				assert.deepEqual((await browser.evaluate<string[]>(entries)).toSorted(), [
					"any: New thing…",
					"pi.canvas.board: New Board",
					"pi.coding.project: New project…",
				]);
				assert.equal(
					await browser.evaluate(
						`document.querySelector("[data-coding-new-menu]").closest('[role="dialog"]') !== null`,
					),
					viewport.phone,
					"a sheet on a phone",
				);
				await browser.settled("[data-coding-new-menu]");
				await shoot(page, `new-${viewport.phone ? "phone" : "desktop"}`);
				await browser.click('[data-coding-new-entry="pi.canvas.board"]');
				// Its own form, not the list of all kinds.
				await browser.wait(`document.querySelector('[class*="_make_step_foot"]') !== null`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		},
	);

it("says a phone's tabs as tabs, and goes between them by keys", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(PHONE);
	const { browser } = page;
	const TABS = `[...document.querySelectorAll('[data-coding-strip] [role="tablist"] [role="tab"]')]`;
	const add = async (name: string, count: number) => {
		await browser.click("[data-studio-title]");
		const row = `[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.startsWith(${JSON.stringify(name)}))`;
		await browser.wait(`${row} !== undefined`);
		await browser.evaluate(`${row}.click()`);
		await browser.wait(`${TABS}.length === ${count}`);
	};
	try {
		await named(page, "Add Apple Pay");
		await add("Files", 2);
		assert.deepEqual(
			await browser.evaluate(`${TABS}.map((tab) => [tab.textContent, tab.getAttribute("aria-selected")])`),
			[
				["Chat", "false"],
				["Files", "true"],
			],
		);
		// Two are closed by the ×: no menu for them.
		assert.equal(
			await browser.evaluate(`document.querySelectorAll("[data-coding-strip] button:not([role=tab])").length`),
			1,
		);
		await add("Terminals", 3);
		await add("Changes", 4);
		// The one shown is all in sight, with its ×.
		await browser.wait(`(() => {
			const list = document.querySelector('[data-coding-strip] [role="tablist"]').getBoundingClientRect();
			const tab = document.querySelector("[data-coding-chip][data-active]").getBoundingClientRect();
			return tab.left >= list.left - 1 && tab.right <= list.right + 1;
		})()`);
		await browser.wait(
			`document.querySelector('[role="dialog"] [data-row-list], [data-studio-title][aria-expanded="true"]') === null`,
		);
		const middle = `(({ top, bottom }) => Math.round((top + bottom) / 2))`;
		assert.equal(
			await browser.evaluate(
				`${middle}(document.querySelector("[data-coding-strip] button:not([role=tab], [data-coding-chip-close]) svg").getBoundingClientRect()) - ${middle}(document.querySelector("[data-coding-chip][data-active]").getBoundingClientRect())`,
			),
			0,
			"what ends the row stands on its line",
		);
		await shoot(page, "strip-phone");
		// Keys go from one to the next.
		await browser.evaluate(`${TABS}.at(-1).focus()`);
		for (const type of ["rawKeyDown", "keyUp"])
			await browser.call("Input.dispatchKeyEvent", {
				type,
				key: "ArrowLeft",
				code: "ArrowLeft",
				windowsVirtualKeyCode: 37,
			});
		await browser.wait(`document.activeElement === ${TABS}.at(-2)`);
		// More than two are closed together from the menu.
		await browser.click(`[data-coding-strip] button:not([role=tab], [data-coding-chip-close])`);
		const others = `[...document.querySelectorAll("button, [role=menuitem]")].find((each) => each.textContent === "Close others")`;
		await browser.wait(`${others} !== undefined`);
		await shoot(page, "strip-menu-phone");
		await browser.evaluate(`${others}.click()`);
		await browser.wait(`${TABS}.length === 2`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("has Pi's way around at Home", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(PHONE, [], []);
	const { browser } = page;
	try {
		await browser.wait(`document.querySelector('${app(StudioHome)}') !== null`);
		await browser.click(app(StudioHome));
		await isHome(page);
		await browser.wait(`document.querySelector("[data-studio-home] [data-onboarding-show-around]") !== null`);
		await browser.settled("[data-studio-home] [data-onboarding-show-around]");
		await shoot(page, "home-phone");
		await browser.click("[data-onboarding-show-around]");
		await browser.wait(`new URLSearchParams(location.search).get("app") === "pi.onboarding.app"`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("has the field go along with a message sent by the person's own key", { skip: BROWSER_SKIP }, async () => {
	const { page } = await open(DESKTOP);
	const { browser } = page;
	try {
		await (await page.server.client(page.as, context)).root(async (ctx) => {
			const keys = { "pi.transcript.send": { add: ["alt+shift+enter"], remove: ["enter"] } };
			await (await ctx.get(MyPreferences, { key: "pi.commands.keys" })).set!({ version: 1, value: keys }, ctx);
		}, context);
		await browser.click(app(StudioHome));
		await isHome(page);
		await browser.wait(`document.querySelector("[data-studio-home] [data-coding-start-composer] h2") !== null`);
		await browser.type(FIELD, "Begun by my own key");
		await browser.wait(`document.querySelector("[data-composer-send]:not([data-disabled], :disabled)") !== null`);
		await browser.evaluate(`new MutationObserver((changes) => {
			for (const { addedNodes } of changes)
				for (const node of addedNodes) if (node.matches?.("[data-studio-field]")) window.wentAlong = true;
		}).observe(document.body, { childList: true })`);
		await browser.evaluate(
			`document.querySelector("[data-studio-home] [data-message]").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", altKey: true, shiftKey: true, bubbles: true, cancelable: true }))`,
		);
		await browser.wait(
			`document.querySelector("[data-transcript]")?.textContent.includes("Begun by my own key") === true`,
		);
		assert.equal(await browser.evaluate("window.wentAlong"), true);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

run();
