// The pane beside a session in a real browser, as an experiment goes. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { sessionWith } from "../../plan-review/test/world.ts";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { skip, VIEW } from "../../tasks/test/page.ts";
import { attempt, repositoryIn, start, TOOLS, waitFor } from "./world.ts";

const SHOTS = "/tmp/pi-autoresearch";
const code = (text: string) => callAnswer("codemode", { code: text });

test("a person follows an experiment, pauses it and lets it go on", { skip, timeout: 240_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-autoresearch-page-")));
	const folder = join(dir, "repo");
	mkdirSync(folder);
	const repo = repositoryIn(folder, "jj");
	const plugins = [...(await installed(dir, ["autoresearch"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
	const lacks = (selector: string) => browser.wait(`document.querySelector('${selector}') === null`);
	const says = (words: string) =>
		browser.wait(`document.querySelector('[data-autoresearch]')?.innerText.includes(${JSON.stringify(words)})`);
	try {
		const go = join(dir, "go");
		const slow = `${waitFor(61, go)}; test ! -e broken; echo "METRIC bytes=$(cat size)"`;
		const script = [
			code(start({ maxRuns: 6, script: `set -e\n${slow}` })),
			code(attempt(80, { why: "Fewer bytes are fewer bytes" })),
			code(attempt(90, { learned: "The header was the largest part" })),
			code(
				`await tools.write({ path: "broken", content: "" }); return await ${TOOLS}run({ what: "Drop the footer" });`,
			),
			code(attempt(64)),
			code(attempt(61)),
			"I stop here.",
			code(attempt(70)),
			"It has had its runs.",
			code(`return await ${TOOLS}finish({ reason: "Nothing is left to take out." });`),
			"Done.",
		];
		const { session, say } = await sessionWith(server, page.as, folder, script);
		await page.open(`/at/w/${session}`);
		await has("[data-coding-add]");
		await browser.click("[data-coding-add]");
		await browser.click('[data-coding-add-item="natsume.autoresearch.pane"]');
		await says("No experiments yet");
		await looks(page, SHOTS, "empty", VIEW);

		await say("Make it small.");
		await says("Size 64");
		await has('[data-autoresearch-state="running"]');
		await looks(page, SHOTS, "running", VIEW);

		// While the slow run is measured.
		await browser.click("[data-autoresearch-pause]");
		await has('[data-autoresearch-state="paused"]');
		await browser.wait(`document.activeElement.matches("[data-autoresearch-resume]")`);
		await says("Paused by");
		writeFileSync(go, "");
		await says("Size 61");
		await browser.wait(`document.querySelectorAll("[data-autoresearch-run]").length === 6`);
		await lacks("[data-autoresearch-pause]");

		// The last run of the six, and then more.
		await browser.click("[data-autoresearch-resume]");
		await says("It has had all its runs");
		await says("6 of 6");
		await says("Allow 30 more runs");
		await browser.click("[data-autoresearch-script] summary");
		await browser.click("[data-autoresearch-run] details summary");
		await looks(page, SHOTS, "limit", VIEW);
		await browser.click("[data-autoresearch-resume]");
		await has('[data-autoresearch-state="finished"]');
		await says("Nothing is left to take out.");
		await says("6 of 36");
		await lacks("[data-autoresearch-resume]");
		await looks(page, SHOTS, "finished", VIEW);
		assert.deepEqual(repo.subjects(), ["Size 61", "Size 64", "Size 80", "base"]);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
