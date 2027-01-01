// The group in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the test is skipped.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";

const VIEW = { width: 1280, height: 900, phone: false };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;
const KINDS = ["natsume.autocompact.defaults", "natsume.dictation.board"];

test("lists the settings below Archive only, and opens them", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-sidebar-settings-")));
	const plugins = await installed(dir, ["autocompact", "dictation", "sidebar-settings"]);
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser } = page;
	const item = (kind: string) => `[data-sidebar-settings-item="${kind}"]`;
	try {
		await page.open("/?app=pi.coding.app");
		for (const kind of KINDS) await browser.wait(`document.querySelector('${item(kind)} a') !== null`);
		const sections = await browser.evaluate<string[]>(
			'[...document.querySelectorAll("[data-coding-section]")].map((each) => each.dataset.codingSection)',
		);
		assert.deepEqual(sections.slice(-2), ["pi.coding.archive-section", "natsume.sidebar-settings.group"]);
		assert.equal(
			await browser.evaluate<number>('document.querySelectorAll("[data-coding-places] [data-coding-thing]").length'),
			0,
			"none among the places",
		);
		await looks(page, "/tmp/pi-sidebar-settings", "group", VIEW);

		await browser.click(`${item(KINDS[0]!)} a`);
		await browser.wait('document.body.innerText.includes("Auto-compaction enabled")');
		await looks(page, "/tmp/pi-sidebar-settings", "autocompact", VIEW);
		await browser.click(`${item(KINDS[1]!)} a`);
		await browser.wait('!document.body.innerText.includes("Auto-compaction enabled")');
		await browser.wait('document.querySelector("main, [data-main]") !== null');
		await looks(page, "/tmp/pi-sidebar-settings", "dictation", VIEW);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
