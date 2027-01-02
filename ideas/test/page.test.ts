// The Ideas page in a real browser, at a phone's size. It needs Chromium: CHROMIUM_BIN names it, and without one the
// test is skipped.

import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { clone } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { press as pressOn } from "../../tasks/test/press.ts";
import { IdeasKind } from "../contract.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("adds, reads, edits, drops, restores and starts an idea", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-page-")));
	const plugins = await installed(dir, ["jj", "tasks", "ideas"]);
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	const shot = (name: string) => browser.screenshot(`/tmp/pi-ideas/${name}.png`);
	try {
		const api = clone(dir, "api");
		/** Calls the plugins as the person does from elsewhere, such as a second device. */
		const elsewhere = async (change: (title: string) => string | undefined) => {
			await (await server.client(page.as, context)).root(async (ctx) => {
				const thing = await server.host.root(async (root) => {
					const seeded = (await root.get(OneThing, { kind: IdeasKind.name })).thing;
					return until(seeded, (id) => id !== "", within("the ideas", root));
				}, context);
				const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const ideas = withTicks(found, "manage")!;
				const [first] = await until(ideas.open, (rows) => rows.length > 0, within("an idea", ctx));
				const { idea, revision, title, sources } = first!;
				const text = change(title)!;
				await ideas.edit({ idea, revision, title, sources: [...sources], text }, ctx);
			}, context);
		};
		await server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
			const thing = await until(seeded, (id) => id !== "", within("the tasks", root));
			await (await server.client(page.as, context)).root(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const settings = { roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" };
				await withTicks(found, "manage")!.configure(settings, ctx);
			}, context);
		}, context);
		const row = '[data-ideas-row="Retry the fetch"]';
		const ready = (selector: string) =>
			browser.wait(`document.querySelector('${selector}:not([disabled])') !== null`);
		const press = (selector: string) => pressOn(page, selector);

		// The form looks for the repositories each time it is built (also when the page's width changes), and their list
		// moves Save down once it is there: a click aimed before then lands on a repository.
		const listed = () => browser.wait('document.querySelector("[data-ideas-repo=api]") !== null');

		await page.open("/?app=natsume.ideas.app");
		await press("[data-ideas-add]");
		await press("[data-ideas-by-hand]");
		await listed();
		await browser.type("[data-ideas-title]", "Retry the fetch");
		await browser.type("[data-ideas-text]", "Retry it.\u{200b} Add a test.");
		await browser.click("[data-ideas-repo=api]");
		await looks(page, "/tmp/pi-ideas", "new", VIEW);
		await listed();
		await press("[data-ideas-save]");
		await browser.wait(`document.querySelector('[data-ideas-group] ${row}') !== null`);
		await looks(page, "/tmp/pi-ideas", "list", VIEW);

		await press(row);
		await browser.wait('document.querySelector("[data-ideas-prompt]") !== null');
		assert.match(await browser.text("[data-ideas-prompt]"), /Retry it\.\\u\{200b\} Add a test\./);
		await looks(page, "/tmp/pi-ideas", "one", VIEW);
		await press("[data-ideas-edit]");
		await listed();
		await browser.type("[data-ideas-text]", " Twice.");
		await press("[data-ideas-save]");
		await browser.wait('document.querySelector("[data-ideas-prompt]")?.innerText.includes("Twice.")');

		await press("[data-ideas-drop]");
		await browser.wait('document.querySelector("[data-ideas-one]") === null');
		await browser.wait(`document.querySelector('[data-ideas-group] ${row}') === null`);
		await browser.wait('document.activeElement?.innerText.includes("Ideas")');
		await browser.click("[data-ideas-ended] summary");
		await press(row);
		// Dropped because it was done: said so afterwards, in the open sheet.
		await looks(page, "/tmp/pi-ideas", "dropped", VIEW);
		await press("[data-ideas-done]");
		await browser.wait('document.querySelector("[data-ideas-one] [data-ideas-done]") === null');
		await browser.wait(`document.querySelector('${row}').innerText.includes("Done")`);
		await press("[data-ideas-restore]");
		await browser.wait(`document.querySelector('[data-ideas-group] ${row}') !== null`);

		// It changes while it is on screen: the first tap starts nothing.
		await ready("[data-ideas-start]");
		await elsewhere(() => "Retry it three times.");
		await browser.wait('document.querySelector("[data-ideas-prompt]")?.innerText.includes("three times")');
		await browser.wait('document.body.innerText.includes("changed since you opened it")');
		await shot("changed");
		await press("[data-ideas-start]");
		await browser.wait('!document.body.innerText.includes("changed since you opened it")');
		const folder = join(dir, "tasks/retry-the-fetch");
		assert.ok(!existsSync(folder));
		await press("[data-ideas-start]");
		await browser.wait('!location.search.includes("natsume.ideas.app")');
		assert.ok(existsSync(join(folder, "api/AGENTS.md")), api);
		await browser.wait('document.body.innerText.includes("Retry it three times.")');
		await shot("session");

		await page.open("/?app=natsume.ideas.app");
		await browser.wait('document.querySelector("[data-ideas-ended]") !== null');
		assert.equal(await browser.evaluate<number>('document.querySelectorAll("[data-ideas-group]").length'), 0);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
