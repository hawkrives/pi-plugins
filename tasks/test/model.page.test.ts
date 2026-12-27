// Choosing a task's model on the Tasks page, in a real browser.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { clone } from "./clones.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "./page.ts";

test("a task starts on the model picked, the usual one preselected", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-model-")));
	const page = await opened(dir);
	const { browser } = page;
	try {
		clone(dir, "api");
		await provider(page, ["Here."]);
		await asOwner(dir, page);

		await page.open("/?app=natsume.tasks.app");
		const picker = "[data-tasks-model-picker]";
		await browser.wait(`document.querySelector("${picker}")?.innerText.includes("faux-1")`);
		await browser.wait('document.querySelector("[data-tasks-repo=api]") !== null');
		await looks(page, "/tmp/pi-tasks", "model", VIEW);
		await browser.click(`${picker} button`);
		const option =
			'[...document.querySelectorAll("[role=option]")].find((each) => each.innerText.includes("faux-thinking"))';
		await browser.wait(`${option} !== undefined`);
		await browser.evaluate(`${option}.setAttribute("data-test-pick", "")`);
		await browser.click("[data-test-pick]");
		await browser.wait(`document.querySelector("${picker}").innerText.includes("faux-thinking")`);
		await browser.type("[data-tasks-name]", "Think");
		await browser.type("[data-tasks-prompt]", "Go.");
		await browser.click("[data-tasks-repo=api]");
		await browser.click("[data-tasks-start]");
		await browser.wait('document.body.innerText.includes("Here.")');
		assert.match(await browser.text("body"), /faux-thinking/);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
