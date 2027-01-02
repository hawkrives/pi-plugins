// The reader beside a session in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { sessionWith } from "../../plan-review/test/world.ts";
import { sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { skip, VIEW } from "../../tasks/test/page.ts";
import { press } from "../../tasks/test/press.ts";
import { GITLAB_ISSUE, ISSUE, MERGE, PULL, recordedForge } from "./stub.ts";

const SHOTS = "/tmp/pi-pulls";
const item = (label: string) => `[data-pulls-item="${label}"]`;

async function opened() {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-pulls-page-")));
	const forge = recordedForge(dir);
	const plugins = [...(await installed(dir, ["pulls"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser } = page;
	return {
		dir,
		forge,
		page,
		...page,
		has: (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`),
		says: (selector: string, words: string) =>
			browser.wait(`document.querySelector('${selector}')?.innerText.includes(${JSON.stringify(words)})`),
		/** Opens another tab of the reader, and something in it. */
		start: async (text: string) => {
			await browser.click("[data-coding-add]");
			await browser.click('[data-coding-add-item="natsume.pulls.pane"]');
			await browser.wait('document.querySelector("[data-pulls-field]") !== null');
			await browser.type("[data-pulls-field]", text);
			await browser.click("[data-pulls-open]");
		},
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

test("a person reads a pull request that the agent opened", { skip, timeout: 240_000 }, async () => {
	const { dir, page, browser, server, has, says, close } = await opened();
	const part = (name: string) => browser.click(`[data-pulls-part="${name}"]`);
	const inPanel = (name: string, selector: string) => `[data-pulls-panel="${name}"] ${selector}`;
	try {
		const code = `return await tools.natsume__pulls__pane__open({ url: ${JSON.stringify(PULL)} });`;
		const script = [callAnswer("codemode", { code }), "It is open beside us.", "Looking."];
		const { session, say } = await sessionWith(server, page.as, dir, script);
		await page.open(`/at/w/${session}`);
		await has("[data-coding-add]");
		const address = await browser.evaluate("location.href");
		await say("Show me the pull request.");

		await has(item("jj-vcs/jj#10982"));
		// Neither the address nor the focus went to it.
		assert.equal(await browser.evaluate("location.href"), address);
		assert.equal(await browser.evaluate(`document.activeElement.closest("[data-pulls-item]") === null`), true);
		await says(item("jj-vcs/jj#10982"), "Allow custom prompt tools");
		await says("[data-pulls-standing]", "2 checks failed");
		await says("[data-pulls-standing]", "Conflicts with main");
		await looks(page, SHOTS, "summary", VIEW);

		await part("timeline");
		await has(inPanel("timeline", '[data-pulls-entry="thread"]'));
		await looks(page, SHOTS, "timeline", VIEW);
		// A comment's place leads to its file.
		await browser.click(inPanel("timeline", "[data-pulls-place]"));
		const file = '[data-pulls-file="cli/src/commands/converge.rs"]';
		await has(`${file} [data-pulls-row]`);
		await browser.wait(`document.activeElement.closest('${file}') !== null`);
		await browser.wait(`document.querySelectorAll("[data-pulls-file]").length === 11`);
		await looks(page, SHOTS, "code", VIEW);

		// Selected lines go to the agent, as they were shown.
		await browser.evaluate(`(() => {
			const rows = document.querySelectorAll('${file} [data-pulls-row]');
			getSelection().setBaseAndExtent(rows[1].lastElementChild, 0, rows[3].lastElementChild, 1);
		})()`);
		const lines = await browser.evaluate<string>(
			`[...document.querySelectorAll('${file} [data-pulls-row]')].slice(1, 4).map((row) => ({ added: "+", removed: "-", same: " " })[row.dataset.pullsRow] + row.dataset.pullsText).join("\\n")`,
		);
		await browser.click("[data-pulls-send]");
		await has("[data-pulls-message]");
		await browser.type("[data-pulls-note]", "Is this safe?");
		await says("[data-pulls-message]", "Is this safe?");
		const message = await browser.evaluate<string>('document.querySelector("[data-pulls-message]").textContent');
		assert.match(
			message,
			/^<excerpt of="jj-vcs\/jj#10982: Allow custom prompt tools" at="cli\/src\/commands\/converge\.rs, lines? \d+/,
		);
		const escaped = lines
			.replaceAll("&", "&amp;")
			.replaceAll('"', "&quot;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;");
		assert.ok(message.includes(`\n${escaped}\n</excerpt>`), message);
		await browser.screenshot(`${SHOTS}/send.png`);
		await browser.click("[data-pulls-send-it]");
		await browser.wait('document.querySelector("[data-pulls-message]") === null');
		await browser.wait('document.body.innerText.includes("Looking.")');
		assert.ok(await browser.evaluate('document.body.innerText.includes("Is this safe?")'));

		// A failed job's log opens where it failed.
		await part("checks");
		const check = '[data-pulls-check="check (rumdl)"]';
		await press(page, `${check} [data-pulls-log-open]`);
		await says(`${check} [data-pulls-log]`, "Process completed with exit code 1.");
		await browser.wait(`(() => {
			const log = document.querySelector('${check} [data-pulls-log]').getBoundingClientRect();
			const error = document.querySelector('${check} [data-mark="error"]').getBoundingClientRect();
			return error.top >= log.top && error.bottom <= log.bottom;
		})()`);
		await browser.screenshot(`${SHOTS}/log.png`);
		await looks(page, SHOTS, "checks", VIEW);

		// Going back finds the code as it was.
		await part("code");
		await has(`${file} [data-pulls-row]`);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await close();
	}
});

test("opens what a person types, each in its own tab", { skip, timeout: 240_000 }, async () => {
	const { dir, page, browser, server, has, says, start, close } = await opened();
	try {
		const { session } = await sessionWith(server, page.as, dir, []);
		await page.open(`/at/w/${session}`);
		await has("[data-coding-add]");

		await start("4");
		await says("[data-pulls-start]", "No repository on GitHub or GitLab was found");
		await looks(page, SHOTS, "start", VIEW);
		// The session's folder now holds two clones, and a number can be either's.
		for (const [name, remote] of [
			["jj", "git@github.com:jj-vcs/jj.git"],
			["cli", "git@gitlab.com:gitlab-org/cli.git"],
		] as const) {
			mkdirSync(join(dir, name));
			sh(join(dir, name), "git", "init", "-q");
			sh(join(dir, name), "git", "remote", "add", "origin", remote);
		}
		await browser.type("[data-pulls-field]", "898");
		await browser.wait('document.querySelector("[data-pulls-field]").value === "4898"');
		await browser.click("[data-pulls-open]");
		await has("[data-pulls-which]");
		await browser.screenshot(`${SHOTS}/which.png`);
		await browser.click("[data-pulls-which] button");
		await has(item("gitlab-org/cli!4898"));
		await looks(page, SHOTS, "merge", VIEW);
		await browser.click('[data-pulls-part="checks"]');
		await says('[data-pulls-check="lint"]', "Failed");

		await start(ISSUE);
		await says(item("jj-vcs/jj#11052"), "Quoted fileset literals");
		await looks(page, SHOTS, "issue", VIEW);
		await start(GITLAB_ISSUE);
		await says(item("gitlab-org/cli#8792"), "stack: import an existing stack");

		// One that isn't there says so, and links to it.
		await start(`${PULL.replace("10982", "1")}`);
		await browser.wait('document.body.innerText.includes("There is nothing with this number")');

		// A reload finds it again, by its address.
		await start(MERGE);
		await has(item("gitlab-org/cli!4898"));
		await page.open(await browser.evaluate<string>("location.pathname + location.search"));
		await has(item("gitlab-org/cli!4898"));
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await close();
	}
});

test("a person comments, approves, and merges, after seeing what each does", { skip, timeout: 240_000 }, async () => {
	const { dir, forge, page, browser, server, has, says, start, close } = await opened();
	const act = (name: string) => `[data-pulls-act="${name}"]`;
	const gone = (selector: string) => browser.wait(`document.querySelector('${selector}') === null`);
	try {
		const ready = (repo: { viewerPermission: string; item: object }) => {
			repo.viewerPermission = "WRITE";
			Object.assign(repo.item, { mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", isCrossRepository: false });
		};
		forge.change("github-pull", ready);
		const { session } = await sessionWith(server, page.as, dir, []);
		await page.open(`/at/w/${session}`);
		await has("[data-coding-add]");
		await start(PULL);
		await has(act("merge"));

		// What was written stays when the sheet is closed.
		await browser.click(act("comment"));
		await browser.type("[data-pulls-comment]", "Looks good.");
		await says("[data-pulls-commenting]", "GitHub posts it as me");
		await browser.screenshot(`${SHOTS}/comment.png`);
		await browser.click("[data-pulls-commenting] button:not([data-pulls-comment-it])");
		await gone("[data-pulls-commenting]");
		assert.deepEqual(forge.done(), []);
		await browser.click(act("comment"));
		await browser.wait('document.querySelector("[data-pulls-comment]").value === "Looks good."');
		await browser.click("[data-pulls-comment-it]");
		await gone("[data-pulls-commenting]");
		assert.equal(forge.done().at(-1)!.at(-1), "body=Looks good.");

		await browser.click(act("approve"));
		await says("[data-pulls-approving]", "me approves it as it stands at commit 13fad774");
		await browser.screenshot(`${SHOTS}/approve.png`);
		// The next reading says that they have.
		forge.changeOnceDone("github-pull", (repo) => {
			ready(repo);
			repo.item.viewerLatestReview = { state: "APPROVED", commit: { oid: repo.item.headRefOid } };
		});
		await browser.click("[data-things-confirm-go]");
		await gone(act("approve"));
		assert.ok(forge.done().at(-1)!.includes("event=APPROVE"));
		// The button that had the focus is gone.
		await browser.wait("document.activeElement !== document.body");

		await browser.click(act("merge"));
		await says("[data-pulls-merging]", "It then deletes the branch");
		await says("[data-pulls-merging]", "2 checks failed");
		await browser.screenshot(`${SHOTS}/merge-sheet.png`);
		forge.changeOnceDone("github-pull", (repo) => {
			ready(repo);
			repo.item.pullState = "MERGED";
		});
		await browser.click("[data-things-confirm-go]");
		await gone(act("merge"));
		assert.ok(forge.done().at(-1)!.includes("merge_method=merge"));
		await says(item("jj-vcs/jj#10982"), "Merged");
		assert.equal(forge.done().length, 3);

		// Nobody let them approve or merge this one.
		await start(MERGE);
		await has(`${item("gitlab-org/cli!4898")} ${act("comment")}`);
		assert.equal(
			await browser.evaluate(`document.querySelectorAll('${item("gitlab-org/cli!4898")} [data-pulls-act]').length`),
			1,
		);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await close();
	}
});
