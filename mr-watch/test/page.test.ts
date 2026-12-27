// MR watch's part of the Tasks page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the
// test is skipped.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone, push } from "./setup.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("shows a task's merge request and that it is ready", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-page-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const plugins = await installed(dir, ["jj", "tasks", "mr-watch"]);
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		await server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
			const thing = await until(seeded, (id) => id !== "", within("the tasks", root));
			await (await server.client(page.as, context)).root(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const tasks = withTicks(found, "manage")!;
				const folder = join(dir, "tasks");
				await tasks.configure({ roots: [join(dir, "clones")], folder, bookmark: "ann/{task}" }, ctx);
				await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx);
			}, context);
		}, context);
		const head = push(join(dir, "tasks/fix/api"), "ann/fix", "a");
		const pr = { repo: "o/api", number: 1, branch: "ann/fix", head };
		forge.write([{ ...pr, checks: "FAILURE" }]);

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.body.innerText.includes("pipeline failed")');
		assert.match(await browser.text("[data-mr-watch]"), /api: o\/api#1 · open, pipeline failed/);
		await looks(page, "/tmp/pi-mr-watch", "failed", VIEW);

		forge.write([{ ...pr, state: "MERGED", endedAt: new Date().toISOString() }]);
		await browser.wait('document.querySelector("[data-mr-watch-ready]") !== null');
		await looks(page, "/tmp/pi-mr-watch", "ready", VIEW);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
