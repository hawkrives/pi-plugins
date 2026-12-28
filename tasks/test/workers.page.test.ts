// Allowing workers and seeing them under their coordinator, in a real browser.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, ids } from "@earendil-works/pi-roam/v1/testing";
import { clone } from "./clones.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "./page.ts";
import { conversationOf } from "./sessions.ts";

test(
	"every worker's prompt is read before the one yes, and workers stand under it",
	{
		skip,
		timeout: 180_000,
	},
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-workers-page-")));
		const page = await opened(dir);
		const { browser } = page;
		try {
			const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
			const long = `Do the web.\n${"A long line of what to do. ".repeat(40)}\nThe very end of the prompt.`;
			const workers = [
				{ name: "api", sources: [api], prompt: "Do the api." },
				{ name: "web", sources: [web], prompt: long },
			];
			const input = JSON.stringify({ why: "Two repositories, two agents.", workers });
			const start = callAnswer("codemode", {
				code: `return await tools.natsume__tasks__tasks__start_workers(${input})`,
			});
			// The first offered model is the workers'.
			await provider(page, ["Done."], "Faux");
			const made = await provider(page, [start, "Noted."], "Boss");
			let session = "";
			await asOwner(dir, page, async (tasks, ctx) => {
				({ session } = await tasks.create({ name: "Upgrade", prompt: "", sources: [api] }, ctx));
				const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
				const feed = withTicks(await conversationOf(session as never, ctx, model), "send")!;
				await feed.submit({ parts: ["Split it."], whenBusy: "steer", requestId: uuidv7() }, ctx);
			});

			await page.open("/?app=natsume.tasks.app");
			await browser.click(`[aria-label="Open Upgrade"]`);
			await browser.wait('document.querySelector("[data-tasks-workers-request]") !== null');
			await browser.wait('document.body.innerText.includes("The very end of the prompt.")');
			await looks(page, "/tmp/pi-tasks", "workers-request", VIEW);
			await browser.click("[data-tasks-workers-request] [data-tasks-allow]");

			await page.open("/?app=natsume.tasks.app");
			await browser.wait('document.querySelectorAll("[data-tasks-task]").length === 3');
			await looks(page, "/tmp/pi-tasks", "workers", VIEW);
			// Workers that named no model run on one: the coordinator's, with no default set.
			await browser.wait('document.querySelector("[data-tasks-state=working]") === null');
			assert.equal(await browser.evaluate('document.querySelectorAll("[data-tasks-state=failed]").length'), 0);
			assert.ok(
				await browser.evaluate('document.querySelector("[data-tasks-task=upgrade] [data-tasks-check]").disabled'),
			);
			assert.match(await browser.text("[data-tasks-task=upgrade]"), /Finish its workers first/);
			const order = await browser.evaluate<string>(
				'[...document.querySelectorAll("[data-tasks-task]")].map((row) => row.dataset.tasksTask).join(" ")',
			);
			assert.match(order, /^upgrade upgrade-(api|web) upgrade-(api|web)$/);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
