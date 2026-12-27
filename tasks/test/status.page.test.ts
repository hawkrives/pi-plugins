// Each task's state on the Tasks page, in a real browser.

import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, RequestInbox, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { callAnswer, ids } from "@earendil-works/pi-roam/v1/testing";
import { clone } from "./clones.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "./page.ts";
import { conversationOf } from "./sessions.ts";

const SHOWN = `[...document.querySelectorAll("[data-tasks-task]")].map((row) =>
	row.dataset.tasksTask + ":" + row.querySelector("[data-tasks-state]").dataset.tasksState).join(" ")`;

test("shows what each task's agent is doing, what needs the person first", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-status-")));
	const page = await opened(dir);
	const { browser, server } = page;
	try {
		const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
		const add = `return await tools.natsume__tasks__tasks__add_repos({ sources: [${JSON.stringify(web)}] })`;
		// Each session reads its model's script from the start: a model provider for each.
		const scripts = {
			Quiet: undefined,
			Busy: callAnswer("bash", { command: "sleep 120" }),
			// No tool call at all, which fails the run.
			Broken: "\u0001call nothing {",
			Asking: callAnswer("codemode", { code: add }),
		};
		const models = new Map<string, ModelChoice>();
		for (const [name, script] of Object.entries(scripts)) {
			if (script === undefined) continue;
			const made = await provider(page, [script, "Fine."], name);
			models.set(name, { provider: made, model: ids.model("faux-1"), thinking: "off" });
		}
		await asOwner(dir, page, async (tasks, ctx) => {
			for (const name of Object.keys(scripts)) {
				const { session } = await tasks.create({ name, prompt: "", sources: [api] }, ctx);
				const model = models.get(name);
				if (model === undefined) continue;
				const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
				await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
			}
		});

		await page.open("/?app=natsume.tasks.app");
		await browser.wait(`${SHOWN} === "asking:needs-you broken:failed quiet:idle busy:working"`);
		await looks(page, "/tmp/pi-tasks", "status", VIEW);
		// Live: the answer to its request moves it without a reload.
		await (await server.client(page.as, context)).root(async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			await (await ctx.get(Request, { request: row!.request })).answer!({ answer: { allow: false } }, ctx);
		}, context);
		await browser.wait(`${SHOWN}.includes("asking:idle")`);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
