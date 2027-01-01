// Allowing an agent's edit, in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, ids, within } from "@earendil-works/pi-roam/v1/testing";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "../../tasks/test/page.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { IdeasKind } from "../contract.ts";

test("a person reads what an edit changes before they allow it", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-edit-page-")));
	const page = await opened(dir, ["ideas"]);
	const { browser, server } = page;
	try {
		const edit = callAnswer("codemode", {
			code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
				const { idea } = ideas[0];
				const { revision } = await tools.natsume__ideas__ideas__get({ idea });
				return await tools.natsume__ideas__ideas__edit({ idea, revision, prompt: "Retry it thrice.\\u200b" });`,
		});
		const made = await provider(page, [edit, "Edited."], "Boss");
		await asOwner(dir, page, async (tasks, ctx) => {
			const thing = await server.host.root(async (root) => {
				const seeded = (await root.get(OneThing, { kind: IdeasKind.name })).thing;
				return until(seeded, (id) => id !== "", within("the ideas", root));
			}, context);
			const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			await withTicks(found, "manage")!.add({ title: "Retry the fetch", text: "Retry it.", sources: [] }, ctx);
			const { session } = await tasks.create({ name: "Upgrade", prompt: "", sources: [] }, ctx);
			const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session as never, ctx, model), "send")!;
			await feed.submit({ parts: ["Edit it."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});

		await page.open("/?app=natsume.tasks.app");
		await browser.click(`[aria-label="Open Upgrade"]`);
		await browser.wait('document.querySelector("[data-ideas-edit-request]") !== null');
		const shown = await browser.text('[data-ideas-change="text"]');
		assert.match(shown, /Retry it\.[\s\S]*Retry it thrice\.\\u\{200b\}/);
		assert.equal(await browser.evaluate<number>('document.querySelectorAll("[data-ideas-change]").length'), 1);
		await looks(page, "/tmp/pi-ideas", "edit-request", VIEW);
		await browser.click("[data-ideas-edit-request] [data-ideas-allow]");
		await browser.wait('document.body.innerText.includes("Edited.")');
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("a person reads each idea and why before they allow dropping them", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-drop-page-")));
	const page = await opened(dir, ["ideas"]);
	const { browser, server } = page;
	try {
		const drop = callAnswer("codemode", {
			code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
				return await tools.natsume__ideas__ideas__drop({ ideas: ideas.map((each) => each.idea), as: "done", why: "Both are done." });`,
		});
		const made = await provider(page, [drop, "Cleaned."], "Boss");
		await asOwner(dir, page, async (tasks, ctx) => {
			const thing = await server.host.root(async (root) => {
				const seeded = (await root.get(OneThing, { kind: IdeasKind.name })).thing;
				return until(seeded, (id) => id !== "", within("the ideas", root));
			}, context);
			const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const ideas = withTicks(found, "manage")!;
			await ideas.add({ title: "Retry the fetch", text: "Retry it.", sources: [] }, ctx);
			await ideas.add({ title: "Cache the list", text: "Cache it.\u200b", sources: [] }, ctx);
			const { session } = await tasks.create({ name: "Tidy", prompt: "", sources: [] }, ctx);
			const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session as never, ctx, model), "send")!;
			await feed.submit({ parts: ["Clean up."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});

		await page.open("/?app=natsume.tasks.app");
		await browser.click(`[aria-label="Open Tidy"]`);
		await browser.wait('document.querySelector("[data-ideas-drop-request]") !== null');
		const shown = await browser.text("[data-ideas-drop-request]");
		assert.match(shown, /Both are done\./);
		assert.match(shown, /Retry the fetch[\s\S]*Retry it\./);
		assert.match(shown, /Cache the list[\s\S]*Cache it\.\\u\{200b\}/);
		assert.match(shown, /can record these titles again[\s\S]*Mark as done/);
		await looks(page, "/tmp/pi-ideas", "drop-request", VIEW);
		await browser.click("[data-ideas-drop-request] [data-ideas-allow]");
		await browser.wait('document.body.innerText.includes("Cleaned.")');
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
