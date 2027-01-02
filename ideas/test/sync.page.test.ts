// Syncing with another Pi, set up and used on the Ideas page, in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { opened, skip, VIEW } from "../../tasks/test/page.ts";
import { cloneOf, reached } from "./pair.ts";

process.env.PI_IDEAS_SYNC_MS = "3600000";
process.env.PI_IDEAS_SOON_MS = "3600000";

test(
	"a person pairs two Pis, sees what goes, and chooses between two versions",
	{ skip, timeout: 180_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-sync-page-")));
		const [there, here] = [join(dir, "main"), join(dir, "mac")];
		mkdirSync(there);
		mkdirSync(here);
		const main = await testServer({ plugins: await installed(there, ["jj", "tasks", "ideas"]) }, context);
		const page = await opened(here, ["ideas"]);
		const { browser, server } = page;
		const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
		const lacks = (selector: string) => browser.wait(`document.querySelector('${selector}') === null`);
		try {
			await (await main.client(await owner(main, context), context)).root(async (atMain) => {
				await (await server.client(page.as, context)).root(async (atMac) => {
					const { ideas: theirs } = await reached(main, atMain, there);
					const { ideas: ours } = await reached(server, atMac, here);
					await theirs.share({ owners: ["github.com/ann"], seen: [] }, atMain);
					const { token } = await theirs.letIn({}, atMain);
					const api = cloneOf(here, "github.com/ann/api");
					const job = cloneOf(here, "gitlab.com/work/job");
					const { idea } = await ours.add({ title: "Retry the fetch", text: "Retry it.", sources: [api] }, atMac);
					await ours.add({ title: "Work thing", text: "Do it.", sources: [job] }, atMac);
					await ours.add({ title: "Loose thing", text: "Do it.", sources: [] }, atMac);

					await page.open("/?app=natsume.ideas.app");
					await has("[data-ideas-sync]");
					await browser.click("[data-ideas-sync]");
					await has("[data-ideas-sync-settings]");
					await looks(page, "/tmp/pi-ideas", "sync-none", VIEW);
					await browser.type("[data-ideas-address]", `http://127.0.0.1:${main.port}`);
					await browser.type("[data-ideas-token-field]", token);
					await browser.click("[data-ideas-connect]:not([disabled])");
					await lacks("[data-ideas-connect]");

					// What goes is shown before it goes.
					await browser.type("[data-ideas-owners]", "github.com/ann");
					await browser.click("[data-ideas-look]:not([disabled])");
					await has('[data-ideas-would-go="Retry the fetch"]');
					await lacks('[data-ideas-would-go="Work thing"]');
					await looks(page, "/tmp/pi-ideas", "sync-would", VIEW);
					await browser.click("[data-ideas-share]");
					await lacks("[data-ideas-would]");
					await ours.syncNow({}, atMac);
					await browser.wait(
						`document.querySelector("[data-ideas-sync-line]")?.innerText.includes("Synced with")`,
					);
					await looks(page, "/tmp/pi-ideas", "sync-paired", VIEW);
					const rows = await until(theirs.open, (now) => now.length > 0, within("the idea at main", atMain));
					assert.deepEqual(
						rows.map(({ title }) => title),
						["Retry the fetch"],
					);

					// Changed on both: a choice, and no Start until it is made.
					const sources = rows[0]!.sources;
					await theirs.edit(
						{ idea, revision: 1, title: "Retry the fetch", text: "Main's text.", sources },
						atMain,
					);
					await theirs.add({ title: "From main", text: "Do it there.", sources: [] }, atMain);
					await ours.edit(
						{ idea, revision: 1, title: "Retry the fetch", text: "Mac's text.", sources: [api] },
						atMac,
					);
					await page.open("/?app=natsume.ideas.app");
					await has('[data-ideas-conflict="Retry the fetch"]');
					await browser.click('[data-ideas-row="Retry the fetch"]');
					await has("[data-ideas-one]");
					await lacks("[data-ideas-start]");
					await page.open("/?app=natsume.ideas.app");
					await browser.click('[data-ideas-conflict="Retry the fetch"]');
					await has("[data-ideas-choose]");
					assert.match(await browser.text('[data-ideas-version="here"]'), /Mac's text/);
					assert.match(await browser.text('[data-ideas-version="there"]'), /Main's text/);
					await looks(page, "/tmp/pi-ideas", "sync-choose", VIEW);
					await browser.click('[data-ideas-use="there"]');
					await browser.wait(`document.querySelector("[data-ideas-choice-text]").value === "Main's text."`);
					await browser.click("[data-ideas-settle]:not([disabled])");
					await lacks("[data-ideas-conflicts]");

					// One for no repository goes once it is ticked.
					await browser.click('[data-ideas-row="Loose thing"]');
					await has("[data-ideas-tick]");
					await looks(page, "/tmp/pi-ideas", "sync-tick", VIEW);
					await browser.click("[data-ideas-tick]");
					await until(ours.open, (now) => now.some(({ ticked }) => ticked), within("the tick", atMac));
					await ours.syncNow({}, atMac);
					await until(theirs.open, (now) => now.length === 3, within("the ticked idea", atMain));

					// Main is away: the line says so, and a start goes on only when the person says so again.
					await theirs.disconnect({}, atMain);
					await page.open("/?app=natsume.ideas.app");
					await browser.wait(
						`document.querySelector("[data-ideas-sync-line]")?.innerText.includes("sync failed")`,
					);
					await looks(page, "/tmp/pi-ideas", "sync-failed", VIEW);
					await browser.click('[data-ideas-row="Retry the fetch"]');
					await browser.click("[data-ideas-start]:not([disabled])");
					await has("[data-ideas-start-anyway]");
					await looks(page, "/tmp/pi-ideas", "sync-anyway", VIEW);
					// The sheet was drawn anew at another width: it asks the other machine again.
					await browser.click("[data-ideas-start]:not([disabled])");
					await browser.click("[data-ideas-start-anyway]:not([disabled])");
					await until(
						ours.ended,
						(now) => now.some(({ state }) => state === "started"),
						within("the start", atMac),
					);
				}, context);
			}, context);
		} finally {
			await page.close(context);
			await main.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
