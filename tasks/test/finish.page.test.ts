// Finishing a task from its session's menu in the sidebar, in a real browser.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { clone } from "./clones.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, skip, VIEW } from "./page.ts";

const SHEET = "[data-tasks-finish-sheet]";

test("finishes from the sidebar's menu, or says over the session why not", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-finish-")));
	const page = await opened(dir);
	const { browser } = page;
	try {
		const api = clone(dir, "api");
		writeFileSync(join(api, ".git/info/exclude"), ".env\nnode_modules/\n", { flag: "a" });
		const sessions: Record<string, string> = {};
		await asOwner(dir, page, async (tasks, ctx) => {
			for (const name of ["Clean", "Secret"])
				sessions[name] = (await tasks.create({ name, prompt: "", sources: [api] }, ctx)).session;
		});
		const folder = (slug: string) => join(dir, "tasks", slug);
		// What a tool fills doesn't stop it; what a person wrote does.
		for (const slug of ["clean", "secret"]) {
			mkdirSync(join(folder(slug), "api/node_modules/dep"), { recursive: true });
			writeFileSync(join(folder(slug), "api/node_modules/dep/index.js"), "x\n");
		}
		writeFileSync(join(folder("secret"), "api/.env"), "x\n");

		const row = (name: string) => `[data-coding-row='${sessions[name]}']`;
		const finish = async (name: string) => {
			await browser.wait(`document.querySelector("${row(name)}") !== null`);
			await browser.evaluate(`document.querySelector("${row(name)}").dispatchEvent(new MouseEvent("contextmenu",
				{ bubbles: true, cancelable: true, clientX: 80, clientY: 200 }))`);
			await browser.wait(`document.querySelector("[data-coding-action='natsume.tasks.finish']") !== null`);
			await browser.screenshot("/tmp/pi-tasks/finish-menu.png");
			await browser.click("[data-coding-action='natsume.tasks.finish']");
			await browser.wait(`document.querySelector("${SHEET}") !== null`);
		};
		await page.open("/?app=natsume.tasks.app");
		await browser.click(`[aria-label="Open Secret"]`);
		await finish("Secret");
		await browser.wait(`document.querySelector("${SHEET} [data-tasks-report]") !== null`);
		assert.match(await browser.text(SHEET), /Not finished yet[\s\S]*ignored files\s*\.env/);
		assert.ok(existsSync(folder("secret")));
		await looks(page, "/tmp/pi-tasks", "finish-refused", VIEW);

		// Back closes it and nothing is gone; asked again, it can be finished anyway.
		await browser.evaluate("history.back()");
		await browser.wait(`document.querySelector("${SHEET}") === null`);
		assert.ok(existsSync(folder("secret")));
		await finish("Secret");
		await browser.click(`${SHEET} [data-tasks-finish]`);
		await browser.wait(`document.querySelector("[data-tasks-finished]") !== null`);
		assert.ok(!existsSync(folder("secret")));
		// The session's page is gone from under it, and the sheet stays.
		await browser.wait(`document.querySelector("${row("Secret")}") === null`);
		await new Promise((settled) => setTimeout(settled, 1000));
		assert.match(await browser.text(SHEET), /Finished\./);
		await looks(page, "/tmp/pi-tasks", "finish-done", VIEW);
		await browser.click(`${SHEET} button`);
		await browser.wait(`document.querySelector("${SHEET}") === null`);
		await browser.screenshot("/tmp/pi-tasks/finish-after.png");

		// From another page: the session opens under the sheet, and nothing is asked.
		await finish("Clean");
		await browser.wait(`document.querySelector("[data-tasks-finished]") !== null`);
		assert.ok(!existsSync(folder("clean")));
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
