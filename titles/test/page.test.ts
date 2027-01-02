// "Rename automatically" on a session's menu in the sidebar, in a real browser.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { modelStub } from "../../dreaming/test/stubs.ts";
import { asServer, piOf, say, stubProvider } from "../../dreaming/test/world.ts";
import { installed } from "../../tasks/test/installed.ts";

const VIEW = { width: 1280, height: 900, phone: false };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("renames a session from its menu", { skip, timeout: 180_000 }, async () => {
	// The session is not a new chat: the server gives up waiting to name it before the test ends.
	process.env.PI_TITLES_WAIT_MS = "100";
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-titles-page-")));
	const model = await modelStub((system) => (system.startsWith("You name a chat") ? "Tidy the docs" : "Noted."));
	const page = await openPage({ plugins: await installed(dir, ["titles"]), as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	try {
		const provider = await stubProvider(server, model.url);
		// A name someone chose, so only asking changes it.
		const pi = await piOf(server);
		const session = await asServer(server, async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const what = { workspace: pi, name: "Work talk", input: {}, by };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, what, ctx)).workspace);
		});
		await (await server.client(page.as, context)).root(
			(ctx) => say(ctx, session, provider, "Tidy the docs, please.", "stub-1"),
			context,
		);

		const row = `[data-coding-row='${session}']`;
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("${row}") !== null`);
		assert.match(await browser.text(row), /Work talk/);
		await browser.evaluate(`document.querySelector("${row}").dispatchEvent(new MouseEvent("contextmenu",
			{ bubbles: true, cancelable: true, clientX: 80, clientY: 200 }))`);
		const item = "[data-coding-action='natsume.titles.rename']";
		await browser.wait(`document.querySelector("${item}") !== null`);
		await browser.screenshot("/tmp/pi-titles/menu.png");
		await browser.click(item);
		await browser.wait(`document.querySelector("${row}").textContent.includes("Tidy the docs")`);
	} finally {
		await page.close(context);
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
