// What a run did, as a person meets it in a chat, on a desktop and a phone.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; TITLES_SHOTS=<folder> keeps screenshots.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";

const says = (text: string) => `document.body.textContent.includes(${JSON.stringify(text)})`;
const LINE = `getComputedStyle(document.querySelector("[data-titles-doing] [class*=ticker-module_viewport]") ?? document.body, "::before").content`;

it("says in a chat what a run of steps did, also after the page is opened again", { skip: BROWSER_SKIP }, async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-titles-steps-"));
	const plugins = [...(await installed(dir, ["titles"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: DESKTOP, colorScheme: "dark" }, context);
	const { browser, server } = page;
	const shot = async (name: string) => {
		if (process.env.TITLES_SHOTS === undefined) return;
		await new Promise((resolve) => setTimeout(resolve, 800));
		await browser.screenshot(join(process.env.TITLES_SHOTS, `${name}.png`));
	};
	try {
		await page.open(`/?app=${CodingApp}`);
		await browser.wait(`document.querySelector("[data-coding-rail]") !== null`);
		const root = await browser.evaluate<WorkspaceId>(
			`document.querySelector("[data-coding-rail]").dataset.codingRail`,
		);
		// A request that holds no answer, as the line's, always gets the first text.
		const line = "1: Repeated the flaky guard test under load and found the stale cache that makes it fail";
		const script = [line, callAnswer("bash", { command: "echo tried; exit 3" }), "It fails now and then."];
		await testModelProvider(server, { workspace: root, by: page.as, script }, context);
		const start = "[data-coding-start-composer]";
		await browser.wait(`document.querySelector("${start} [data-message]") !== null`);
		await browser.type(`${start} [data-message]`, "Hello");
		await browser.click(`${start} [data-composer-send]`);
		const session = "[data-coding-session]";
		await browser.wait(`document.querySelector("${session} [data-transcript-answer]") !== null`);
		await browser.type(`${session} [data-message]`, "Try the test");
		await browser.click(`${session} [data-composer-send]`);
		await browser.wait(says("It fails now and then."));
		await browser.wait(`${LINE}.includes("the stale cache that makes it fail")`);
		assert.equal(await browser.evaluate(LINE.replace("::before", "::after")), '" · 1 failed"');
		await shot("doing-desktop");
		await browser.size(PHONE);
		await browser.reload();
		await browser.wait(`${LINE}.includes("the stale cache that makes it fail")`);
		// In full: two lines or more, all of them inside the row, and the time beside the first.
		const seen = await browser.evaluate<{
			height: number;
			line: number;
			cut: boolean;
			end: number;
			gap: number;
		}>(`(() => {
			const line = document.querySelector("[data-titles-doing] [data-transcript-activity]");
			const words = line.querySelector("[class*=ticker-module_viewport]");
			const end = line.querySelector("[class*=ticker-module_end]").getBoundingClientRect();
			const pad = parseFloat(getComputedStyle(words).paddingTop);
			const top = words.getBoundingClientRect().top + pad;
			return {
				height: words.clientHeight - 2 * pad,
				line: parseFloat(getComputedStyle(words).lineHeight),
				cut: words.scrollHeight > words.clientHeight + 1 || words.scrollWidth > words.clientWidth + 1,
				end: Math.abs((end.top + end.bottom) / 2 - top),
			};
		})()`);
		await shot("doing-phone");
		assert.ok(seen.height >= seen.line * 2 - 1);
		assert.equal(seen.cut, false);
		assert.ok(Math.abs(seen.end - seen.line / 2) <= 1, `the time stands at ${seen.end}`);
		// A chat read at its end stays there as the line comes and takes more room.
		await browser.size({ ...PHONE, height: 420 });
		await browser.reload();
		await browser.wait(`${LINE}.includes("the stale cache that makes it fail")`);
		await browser.wait(`(() => {
			const chat = document.querySelector("[data-transcript-scroller]");
			return chat.scrollHeight > chat.clientHeight + 40 && chat.scrollHeight - chat.scrollTop - chat.clientHeight < 2;
		})()`);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
