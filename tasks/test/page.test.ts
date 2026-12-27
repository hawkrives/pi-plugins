// The Tasks page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the test is skipped.

import assert from "node:assert/strict";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { clone, sh } from "./clones.ts";

const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("starts a task from the page, shows its changes, finishes it", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-page-")));
	const plugins = ["jj", "tasks"].map((name) => join(dir, "plugins", name));
	for (const name of ["jj", "tasks"]) {
		await cp(join(PLUGINS, name), join(dir, "plugins", name), { recursive: true, verbatimSymlinks: true });
	}
	const page = await openPage({ plugins, as: owner, viewport: { width: 1280, height: 900, phone: false } }, context);
	const { browser, server } = page;
	try {
		for (const name of ["api", "web"]) clone(dir, name);
		await server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
			const thing = await until(seeded, (id) => id !== "", within("the tasks", root));
			await (await server.client(page.as, context)).root(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const settings = { roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" };
				await withTicks(found, "manage")!.configure(settings, ctx);
			}, context);
		}, context);

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-repo=web]") !== null');
		await browser.type("[data-tasks-name]", "Both ends");
		await browser.click("[data-tasks-repo=api]");
		await browser.click("[data-tasks-repo=web]");
		await browser.screenshot("/tmp/pi-tasks/new.png");
		await browser.click("[data-tasks-start]");
		await browser.wait('!location.search.includes("natsume.tasks.app")');
		const folder = join(dir, "tasks/both-ends");
		assert.ok(existsSync(join(folder, "web/AGENTS.md")));
		writeFileSync(join(folder, "api/f"), "new\n");
		sh(join(folder, "api"), "jj", "commit", "-m", "change the api");
		writeFileSync(join(folder, "web/AGENTS.md"), "Changed.\n");

		await browser.wait('document.body.innerText.includes("Both ends")');
		await browser.screenshot("/tmp/pi-tasks/session.png");
		await page.open(`${await browser.evaluate<string>("location.pathname")}/-/~side/pi.vcs.changes`);
		await browser.wait('document.body.innerText.includes("web")');
		await browser.wait('document.body.innerText.includes("Changed.")');
		assert.doesNotMatch(await browser.text("body"), /No base branch/);
		await browser.screenshot("/tmp/pi-tasks/changes.png");

		await page.open("/?app=natsume.tasks.app");
		await browser.click("[data-tasks-check]");
		await browser.wait('document.querySelector("[data-tasks-report]") !== null');
		await browser.screenshot("/tmp/pi-tasks/finish.png");
		assert.match(await browser.text("[data-tasks-report]"), /api: commits that aren't pushed/);
		await browser.click("[data-tasks-finish]");
		await browser.wait('document.querySelector("[data-tasks-task]") === null');
		assert.ok(!existsSync(folder));
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
