// Saying an idea to an agent on the Ideas page, in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "../../tasks/test/page.ts";

test("an idea is said, asked about, filed and closed", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-chat-page-")));
	const page = await opened(dir, ["ideas"]);
	const { browser } = page;
	const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
	const says = (words: string) => browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
	const send = async (words: string) => {
		await has("[data-composer] [contenteditable=true], [data-composer] textarea");
		await browser.type("[data-composer] [contenteditable=true], [data-composer] textarea", words);
		await has("[data-composer-send]:not([disabled])");
		await browser.click("[data-composer-send]");
	};
	try {
		const file = callAnswer("codemode", {
			code: 'return await tools.natsume__ideas__ideas__record({ title: "Dark mode", prompt: "Follow the system.", repos: [] })',
		});
		await provider(page, ["Should it follow the system?", file, "I filed it."]);
		await asOwner(dir, page);

		await page.open("/?app=natsume.ideas.app");
		await has("[data-ideas-add]");
		await browser.click("[data-ideas-add]");
		await browser.wait('document.querySelector("[data-ideas-chat=new]")?.innerText.includes("faux-1")');
		await looks(page, "/tmp/pi-ideas", "chat-new", VIEW);
		await send("I want a dark mode");
		await says("Should it follow the system?");
		await looks(page, "/tmp/pi-ideas", "chat-asks", VIEW);

		// Left and come back to.
		await browser.click("[data-ideas-back]");
		await has("[data-ideas-chat-row]");
		await looks(page, "/tmp/pi-ideas", "chat-list", VIEW);
		await browser.click("[data-ideas-chat-row]");
		await says("Should it follow the system?");

		await send("Yes");
		await says("I filed it.");
		await has("[data-ideas-filed] [data-things-row], [data-ideas-filed] button");
		await looks(page, "/tmp/pi-ideas", "chat-filed", VIEW);
		await browser.click("[data-ideas-filed] button");
		await browser.wait('document.querySelector("[data-ideas-prompt]")?.innerText.includes("Follow the system.")');
		await browser.evaluate("history.back()");
		await browser.wait('document.querySelector("[data-ideas-prompt]") === null');

		await browser.click("[data-ideas-end]");
		await has('[data-ideas-group] [data-ideas-row="Dark mode"]');
		await browser.wait('document.querySelector("[data-ideas-chats]") === null');
		await browser.wait('document.activeElement?.innerText.includes("Ideas")');
		assert.equal(await browser.evaluate<string>("location.search"), "?app=natsume.ideas.app");
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
