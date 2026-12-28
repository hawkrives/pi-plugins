// The composer in a real browser, measured: the rules lean on Pi's markup, so an update of Pi shows here. It needs
// Chromium: CHROMIUM_BIN names it, and without one the test is skipped.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";

const PHONE = { width: 390, height: 844, phone: true };
const DESKTOP = { width: 1280, height: 900, phone: false };
const LONG = "Please look at the log first, then tell me what you would change before you change anything at all.";
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

/** Where the composer's parts stand, in the page's pixels. */
const MEASURE = `(() => {
	const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
	const field = box("[data-composer-field]");
	const text = box("[data-message]");
	const attach = box("[data-composer-attach]");
	const end = box("[data-composer-send], [data-composer-stop]");
	const footer = document.querySelector("[data-composer-footer]");
	return {
		height: field.height,
		left: attach.left - field.left,
		right: field.right - end.right,
		beside: attach.right <= text.left + 1 && text.right <= end.left + 1,
		below: attach.top >= text.bottom - 1 && end.top >= text.bottom - 1,
		textShare: text.width / field.width,
		footer: footer !== null && footer.checkVisibility(),
	};
})()`;

type Measured = {
	height: number;
	left: number;
	right: number;
	beside: boolean;
	below: boolean;
	textShare: number;
	footer: boolean;
};

for (const [size, view] of [["phone", PHONE] as const, ["desktop", DESKTOP] as const]) {
	test(`is one line high, grows to full width, and turns off (${size})`, { skip, timeout: 180_000 }, async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-one-line-")));
		const plugins = [...(await installed(dir, ["dictation", "one-line-composer"])), TEST_MODEL_PROVIDER];
		const page = await openPage({ plugins, as: owner, viewport: view, ownServer: "applies a change" }, context);
		const { browser, server } = page;
		const measure = () => browser.evaluate<Measured>(MEASURE);
		const pause = () => new Promise((settled) => setTimeout(settled, 600));
		const oneRow = async () => {
			await browser.wait('!document.querySelector("[data-composer-field]").hasAttribute("data-one-line-grown")');
			const now = await measure();
			assert.ok(now.height <= 48, `${now.height}px high`);
			assert.ok(now.left <= 8 && now.right <= 8, `+ ${now.left}px and Send ${now.right}px from the edges`);
			assert.ok(now.beside, "the text stands between + and Send");
		};
		const grown = async () => {
			await browser.wait('document.querySelector("[data-composer-field]").hasAttribute("data-one-line-grown")');
			const now = await measure();
			assert.ok(now.below, "the buttons stand below the text");
			assert.ok(now.textShare > 0.95, `the text has ${now.textShare} of the width`);
			assert.ok(now.left <= 8 && now.right <= 8);
		};
		const blur = () => browser.evaluate("document.activeElement.blur()");
		const shown = () =>
			browser.evaluate<boolean>('document.querySelector("[data-composer-footer]").checkVisibility()');
		try {
			await server.host.root(async (root) => {
				const pi = await (await root.get(Things, {})).pi({}, root);
				const script = ["An answer.", callAnswer("bash", { command: "sleep 30" }), "Done."];
				await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
			}, context);

			await page.open("/?app=pi.coding.app");
			await browser.wait('document.querySelector("[data-composer-send]") !== null');
			await blur();
			await oneRow();
			assert.ok(await shown(), "the start screen keeps its model picker");
			await looks(page, "/tmp/pi-one-line", `${size}-start`, view);

			await browser.type("[data-message]", "Hello");
			await browser.click("[data-composer-send]");
			await browser.wait('location.pathname !== "/" && document.body.innerText.includes("An answer.")');
			await blur();
			await browser.wait('!document.querySelector("[data-composer-footer]").checkVisibility()');
			await oneRow();
			await looks(page, "/tmp/pi-one-line", `${size}-empty`, view);

			// The row under the box: behind its button, and a press in it reaches its button.
			const gone = () => browser.wait('!document.querySelector("[data-composer-footer]").checkVisibility()');
			await browser.click("[data-message]");
			await gone();
			await browser.click("[data-one-line-toggle]");
			assert.ok(await shown());
			await oneRow();
			await browser.click("[data-providers-model-trigger]");
			await browser.wait('document.querySelector("[data-providers-model-trigger]").ariaExpanded === "true"');
			await browser.screenshot(`/tmp/pi-one-line/${size}-picker.png`);
			await browser.escape();
			await browser.wait('document.querySelector("[data-providers-model-trigger]").ariaExpanded !== "true"');
			// The row's other buttons open theirs too.
			for (const [name, button] of [
				["location", "[data-sessions-location]"],
				["context", "[data-figure=context]"],
			]) {
				await browser.click("[data-message]");
				await browser.click(button!);
				await pause();
				await browser.screenshot(`/tmp/pi-one-line/${size}-${name}.png`);
				await browser.escape();
				await pause();
			}
			if (view.phone) {
				// The room for a home indicator goes while writing, whether or not Pi saw the keyboard.
				await browser.evaluate('document.documentElement.style.setProperty("--safe-area-inset-bottom", "34px")');
				const room = () =>
					browser.evaluate<string>('getComputedStyle(document.querySelector("[data-main-foot]")).paddingBottom');
				await blur();
				assert.equal(await room(), "34px");
				await browser.click("[data-message]");
				assert.equal(await room(), "0px");
				await browser.size({ ...view, height: 450 });
				await browser.wait('document.querySelector("[data-composer]").hasAttribute("data-keyboard-up")');
				assert.ok(await shown(), "asked for, it shows with the keyboard up");
				await browser.screenshot(`/tmp/pi-one-line/${size}-keyboard.png`);
				await browser.size(view);
			}
			await browser.click("[data-one-line-toggle]");
			await gone();
			// A reload brings a long draft back grown.
			await browser.type("[data-message]", LONG);
			await grown();
			await page.open(await browser.evaluate<string>("location.pathname"));
			await browser.wait('document.querySelector("[data-message]")?.textContent.includes("log")');
			await grown();
			await browser.click("[data-message]");
			await browser.evaluate('document.execCommand("selectAll"); document.execCommand("delete")');
			await oneRow();
			// Text that fits on a wide line wraps on a narrow one.
			if (!view.phone) {
				await browser.type("[data-message]", LONG.slice(0, 60));
				await oneRow();
				await browser.size(PHONE);
				await grown();
				await browser.size(view);
				await oneRow();
				await browser.click("[data-message]");
				await browser.evaluate('document.execCommand("selectAll"); document.execCommand("delete")');
			}

			await browser.type("[data-message]", "Short");
			await oneRow();
			await browser.type("[data-message]", ` ${LONG} ${LONG}`);
			await grown();
			await browser.evaluate(`{
				const data = new DataTransfer();
				data.items.add(new File(["x"], "test-log.txt", { type: "text/plain" }));
				const input = document.querySelector("[data-composer-field] input[type=file]");
				input.files = data.files;
				input.dispatchEvent(new Event("change", { bubbles: true }));
			}`);
			await browser.wait('document.querySelector("[data-message] [data-chip-id]") !== null');
			await grown();
			await looks(page, "/tmp/pi-one-line", `${size}-grown`, view);

			// Sent: one line again, and Stop stands where Send did.
			await browser.click("[data-composer-send]");
			await browser.wait('document.querySelector("[data-composer-stop]") !== null');
			await oneRow();
			await looks(page, "/tmp/pi-one-line", `${size}-working`, view);
			await browser.type("[data-message]", "@");
			await browser.wait('document.querySelector("[data-suggestions]") !== null');
			await browser.screenshot(`/tmp/pi-one-line/${size}-mention.png`);
			await browser.escape();
			await browser.click("[data-composer-send]");

			// Turned off: Pi's own box.
			const manifest = join(dir, "package", "package.json");
			const installedPlugins = JSON.parse(await readFile(manifest, "utf8"));
			installedPlugins.chord.plugins = ["dictation"];
			await writeFile(manifest, JSON.stringify(installedPlugins));
			await server.apply(context);
			await browser.wait('!document.documentElement.hasAttribute("data-one-line-composer")');
			await browser.wait('document.querySelector("[data-composer-field]")?.getBoundingClientRect().height > 70');
			assert.equal(await browser.evaluate<number>("document.adoptedStyleSheets.length"), 0);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
}
