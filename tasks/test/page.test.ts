// The Tasks page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the test is skipped.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { looks } from "./looks.ts";
import { asOwner, opened } from "./page.ts";

const VIEW = { width: 1280, height: 900, phone: false };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("starts a task from the page, shows its changes, finishes it", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-page-")));
	const plugins = await installed(dir, ["jj", "tasks"]);
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	try {
		for (const name of ["api", "web"]) clone(dir, name);
		/** Saves the settings as the person does from elsewhere, such as a second device. */
		const configure = (bookmark: string) =>
			server.host.root(async (root) => {
				const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
				const thing = await until(seeded, (id) => id !== "", within("the tasks", root));
				await (await server.client(page.as, context)).root(async (ctx) => {
					const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
					const settings = { roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark };
					await withTicks(found, "manage")!.configure(settings, ctx);
				}, context);
			}, context);
		await configure("task/{task}");

		await page.open("/?app=natsume.tasks.app");
		// The list below moves what is under it once it is there.
		await browser.wait('document.querySelector("[data-tasks-repo=web]") !== null');
		await browser.click("summary");
		await browser.type("[data-tasks-roots]", "/typed");
		await configure("mine/{task}");
		await browser.wait('document.body.innerText.includes("were saved elsewhere")');
		assert.match(await browser.evaluate<string>('document.querySelector("[data-tasks-roots]").value'), /\/typed/);
		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-repo=web]") !== null');
		await browser.type("[data-tasks-prompt]", "Both ends");
		await browser.click("[data-tasks-repo=api]");
		await browser.click("[data-tasks-repo=web]");
		await looks(page, "/tmp/pi-tasks", "new", VIEW);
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

		// What finishing would delete, too: ignored files among it.
		writeFileSync(join(folder, "notes.txt"), "x\n");
		writeFileSync(join(dir, "clones/api/.git/info/exclude"), ".env\nnode_modules/\n", { flag: "a" });
		writeFileSync(join(folder, "api/.env"), "x\n");
		mkdirSync(join(folder, "api/node_modules/dep"), { recursive: true });
		writeFileSync(join(folder, "api/node_modules/dep/index.js"), "x\n");

		await page.open("/?app=natsume.tasks.app");
		await browser.click("[data-tasks-check]");
		await browser.wait('document.querySelector("[data-tasks-report]") !== null');
		await looks(page, "/tmp/pi-tasks", "finish", VIEW);
		assert.match(await browser.text("[data-tasks-report]"), /api: commits that aren't pushed/);
		const listed = await browser.text("[data-tasks-report]");
		assert.match(listed, /api: ignored files\s*\.env\s*node_modules\/ \(generated\)/);
		assert.match(listed, /Outside the repositories\s*notes\.txt/);
		await browser.click("[data-tasks-finish]");
		await browser.wait('document.querySelector("[data-tasks-task]") === null');
		assert.ok(!existsSync(folder));
		await browser.wait('document.activeElement?.textContent === "Current tasks"');
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("starts a task with no repository from the page", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-page-none-")));
	const page = await opened(dir);
	const { browser } = page;
	try {
		clone(dir, "api");
		await asOwner(dir, page);
		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-repo=api]") !== null');
		await browser.type("[data-tasks-prompt]", "Read about it");
		const button = () => browser.text("[data-tasks-start]");
		// The words say that no repository is picked, so that a forgotten tick shows.
		assert.equal(await button(), "Start without a repository");
		await browser.click("[data-tasks-repo=api]");
		assert.equal(await button(), "Start task");
		await browser.click("[data-tasks-repo=api]");
		await looks(page, "/tmp/pi-tasks", "no-repository", VIEW);
		await browser.click("[data-tasks-start]");
		await browser.wait('!location.search.includes("natsume.tasks.app")');
		assert.ok(existsSync(join(dir, "tasks/read-about-it/.pi-task.json")));

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-task=read-about-it]") !== null');
		assert.match(await browser.text("[data-tasks-task=read-about-it]"), /No repository/);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
