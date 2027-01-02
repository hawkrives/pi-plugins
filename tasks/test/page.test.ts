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
import { branched } from "./branches.ts";
import { clone, sh } from "./clones.ts";
import { installed } from "./installed.ts";
import { looks } from "./looks.ts";
import { asOwner, opened } from "./page.ts";
import { fakeGh, onGitHub } from "./request-forge.ts";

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
		await browser.click("[data-tasks-settings] summary");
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

test("starts a task from a pull request and from a branch on the page", { skip, timeout: 240_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-page-from-")));
	fakeGh(dir, [{ project: "o/api", number: 7, branch: "feat", author: "alice", title: "Add feat" }]);
	const page = await opened(dir);
	const { browser } = page;
	try {
		const api = branched(dir, "api", "git");
		onGitHub(dir, api, "origin", "o/api", "api");
		const web = branched(dir, "web", "git");
		await asOwner(dir, page);
		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-repo=web]") !== null');
		await browser.type("[data-tasks-prompt]", "Look at both");
		const disabled = () => browser.evaluate<boolean>('document.querySelector("[data-tasks-start]").disabled');

		await browser.click("[data-tasks-from-request] summary");
		await browser.type("[data-tasks-link]", "https://github.com/o/api/pull/7");
		// A link that isn't looked up would be left out without a word.
		assert.equal(await disabled(), true);
		await browser.click("[data-tasks-look-up]");
		await browser.wait('document.querySelector("[data-tasks-request]") !== null');
		assert.match(await browser.text("[data-tasks-request]"), /o\/api#7 · open\s*Add feat\s*by alice · branch feat/);
		assert.match(await browser.text("[data-tasks-request]"), /Pushes change alice's branch/);
		// Neither way is chosen beforehand, and nothing starts until one is.
		assert.equal(await disabled(), true);
		await browser.click("[data-tasks-request] [data-tasks-way=review]");
		assert.equal(await disabled(), false);

		await browser.click("[data-tasks-repo=web]");
		await browser.click("[data-tasks-starts=web] summary");
		await browser.wait('document.querySelector("[data-tasks-branch=\\"origin/other\\"]") !== null');
		await browser.click('[data-tasks-branch="origin/other"]');
		assert.equal(await disabled(), true);
		await browser.click("[data-tasks-starts=web] [data-tasks-way=carry]");
		assert.equal(await disabled(), false);
		await looks(page, "/tmp/pi-tasks", "from", VIEW);

		await browser.click("[data-tasks-start]");
		await browser.wait('!location.search.includes("natsume.tasks.app")');
		const folder = join(dir, "tasks/look-at-both");
		assert.ok(existsSync(join(folder, "api/feat")));
		assert.ok(existsSync(join(folder, "web/other")));
		assert.match(sh(web, "jj", "bookmark", "list"), /^other/m);

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-task=look-at-both]") !== null');
		assert.match(await browser.text("[data-tasks-task=look-at-both]"), /web \(other\), api \(feat\)/);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
