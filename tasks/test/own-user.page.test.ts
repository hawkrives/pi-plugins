// A task with a user of its own, in a real browser: the choice, and what a person sees before a push.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, ids, within } from "@earendil-works/pi-roam/v1/testing";
import { clone, sh } from "./clones.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "./page.ts";
import { conversationOf } from "./sessions.ts";
import { codingTools, units } from "./units.ts";

test("starts a task with its own user, and pushes what the person saw", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-own-page-")));
	const { folder, restore } = await units(dir);
	const page = await opened(dir);
	const { browser } = page;
	try {
		await codingTools(page.server);
		const api = clone(dir, "api");
		const body = "Says hello.\\n\\nNothing else changes.";
		const pulls = `[{ repo: "api", title: "Say hello", body: "${body}" }]`;
		const work = "cd api && mkdir -p .github/workflows && echo x > .github/workflows/ci.yml && echo hi > hello";
		const script = [
			callAnswer("codemode", {
				code: `await tools.bash({ command: ${JSON.stringify(`${work} && jj commit -m 'say hello' && jj bookmark set task/hello -r @-`)} });
return await tools.natsume__tasks__tasks__push({ pulls: ${pulls} });`,
			}),
			"Pushed.",
		];
		const faux = await provider(page, script as never);
		await asOwner(dir, page);

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-own-user]") !== null');
		await browser.wait('document.querySelector("[data-tasks-repo=api]") !== null');
		await browser.type("[data-tasks-prompt]", "Hello");
		await browser.click("[data-tasks-repo=api]");
		await browser.click("[data-tasks-own-user]");
		await looks(page, "/tmp/pi-tasks", "own-user-new", VIEW);
		await browser.click("[data-tasks-start]");
		await browser.wait('!location.search.includes("natsume.tasks.app")');
		const session = await browser.evaluate<string>("location.pathname");

		await asOwner(dir, page, async (tasks, ctx) => {
			const [task] = await until(tasks.tasks, (now) => now.length === 1, within("the task", ctx));
			assert.ok(task!.folder.startsWith(folder));
			const model = { provider: faux, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(task!.session, ctx, model), "send")!;
			await feed.submit({ parts: ["Say hello."], whenBusy: "steer", requestId: "one" }, ctx);
		});
		await browser.wait('document.querySelector("[data-tasks-push-request] [data-tasks-allow]") !== null');
		const card = await browser.text("[data-tasks-push-request]");
		assert.match(card, /task\/hello on/);
		assert.match(card, /say hello/);
		assert.match(card, /A hello/);
		assert.match(card, /changes what GitHub Actions runs/);
		assert.match(card, /Says hello\.\s+Nothing else changes\./);
		await looks(page, "/tmp/pi-tasks", "own-user-push", VIEW);
		await browser.click("[data-tasks-push-request] [data-tasks-allow]");
		await browser.wait('document.body.innerText.includes("Pushed.")');
		assert.match(sh(api, "git", "ls-remote", "origin"), /refs\/heads\/task\/hello/);

		await page.open(`${session}/-/~side/pi.vcs.changes`);
		await browser.wait('document.body.innerText.includes("say hello")');
		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-tasks-apart]") !== null');
		await looks(page, "/tmp/pi-tasks", "own-user-list", VIEW);
		await browser.click("[data-tasks-check]");
		await browser.wait('document.querySelector("[data-tasks-report]") !== null');
		assert.match(await browser.text("[data-tasks-report]"), /Everything is pushed/);
		await browser.click("[data-tasks-finish]");
		await browser.wait('document.querySelector("[data-tasks-task]") === null');
		for (let tries = 0; tries < 100 && (await left(folder)); tries++)
			await new Promise((wake) => setTimeout(wake, 50));
		assert.ok(!(await left(folder)));
	} finally {
		await page.close(context);
		restore();
		await rm(dir, { recursive: true, force: true });
	}
});

/** Whether a task's user is still there. */
async function left(folder: string): Promise<boolean> {
	return (await readdir(folder)).some((name) => name.endsWith(".home"));
}
