// A person allows a reading from the session that asks, sees it beside the session and ends it, in a real browser.
// It needs Chromium: CHROMIUM_BIN names it. The whole app, as the pane opens from the session's own menu.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "../../tasks/test/page.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { readCall } from "./world.ts";

const SHOTS = "/tmp/pi-session-reader";
const FORM = "[data-session-reader-request]";
const ROW = '[data-session-reader-grant="Build the site"]';

test("a person allows a reading, sees it beside the session and ends it", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-reader-page-")));
	const page = await opened(dir, ["session-reader"]);
	const { browser } = page;
	try {
		let asking = "" as SessionId;
		await asOwner(dir, page, async (tasks, ctx) => {
			const make = async (name: string, script: (session: SessionId) => string[]) => {
				const { session } = await tasks.create({ name, prompt: "", sources: [] }, ctx);
				const made = await provider(page, script(session as SessionId), name);
				const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
				const feed = withTicks(await conversationOf(session as SessionId, ctx, model), "send")!;
				const send = (words: string) =>
					feed.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
				return { session: session as SessionId, send };
			};
			const other = await make("Build the site", () => ["Built."]);
			await other.send("Build it.");
			const mine = await make("Watch the build", () => [readCall(other.session), "I read it."]);
			await mine.send("How is the build?");
			asking = mine.session;
		});

		await page.open("/?app=natsume.tasks.app");
		await browser.click('[aria-label="Open Watch the build"]');
		await browser.wait(
			`document.querySelector('${FORM}') !== null || document.body.innerText.includes("I read it.")`,
		);
		// An agent that answered without a question was refused: say what its call got.
		if (!(await browser.evaluate<boolean>(`document.querySelector('${FORM}') !== null`))) {
			await asOwner(dir, page, async (_tasks, ctx) => {
				const held = withTicks(await conversationOf(asking, ctx), "read")!;
				const { items } = await held.entries({ limit: 100 }, ctx);
				const results = (items as { model?: { role: string; content: unknown }[] }[])
					.flatMap((entry) => entry.model ?? [])
					.filter(({ role }) => role === "toolResult");
				assert.fail(`nobody was asked: ${JSON.stringify(results.map(({ content }) => content))}`);
			});
		}
		assert.match(await browser.text(FORM), /may hold secrets/);
		assert.match(await browser.evaluate<string>("document.body.innerText"), /Read the session "Build the site"/);
		await looks(page, SHOTS, "request", VIEW);
		await browser.click(`${FORM} [data-session-reader-allow="hour"]`);
		await browser.wait('document.body.innerText.includes("I read it.")');

		await browser.click("[data-coding-add]");
		await browser.click('[data-coding-add-item="natsume.session-reader.pane"]');
		await browser.wait(`document.querySelector('${ROW}') !== null`);
		assert.match(await browser.text(ROW), /Build the site[\s\S]*Until [\s\S]*Allowed by /);
		await looks(page, SHOTS, "pane", VIEW);
		await browser.click(`${ROW} button`);
		await browser.wait(`document.querySelector('${ROW}') === null`);
		await browser.wait('document.body.innerText.includes("This session may read no other session.")');
		assert.equal(await browser.evaluate<string>("document.activeElement.textContent"), "What this session may read");
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
