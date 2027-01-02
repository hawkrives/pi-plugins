// The buttons MR watch adds above the message box, as a person meets them in a task's session, in a real browser.
// SHOTS=<folder> keeps pictures.

import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type KindName,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { asOwner, skip, VIEW } from "../../tasks/test/page.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone, push } from "./setup.ts";

const SHOTS = process.env.SHOTS;
const pill = (action: string) => `[data-tung-action="natsume.mr-watch.${action}"]`;

test(
	"opens a request, views it, and finishes, from the buttons above the box",
	{ skip, timeout: 300_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-pills-")));
		const forge = fakeForge(dir);
		process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
		const plugins = [...(await installed(dir, ["jj", "tasks", "mr-watch", "replies"])), TEST_MODEL_PROVIDER];
		const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
		const { browser, server } = page;
		try {
			const api = forgeClone(dir, "github.com", "o/api");
			let session!: SessionId;
			await asOwner(dir, page, async (tasks, ctx) => {
				session = (await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx)).session;
			});
			const folder = join(dir, "tasks", "fix", "api");

			// The model answers the session and the suggestions alike: a finished thread, whose end is the best step.
			const said = JSON.stringify({ open: [], replies: [{ do: "natsume.mr-watch.view-request" }], key: null });
			const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const provider = await testModelProvider(
				server,
				{ workspace: pi, by: page.as, script: [said, said, said, said, said, said] },
				context,
			);
			await server.host.root(async (ctx) => {
				const things = await ctx.get(ThingsList, {
					workspace: session,
					kind: AgentKind.name as KindName,
					from: "",
				});
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				await withTicks(agent, "configure")!.setModel({ model }, ctx);
			}, context);

			const shot = async (name: string) => {
				if (SHOTS !== undefined) await browser.screenshot(`${SHOTS}/${name}.png`);
			};
			const box = "[data-coding-session] [data-message]";
			const say = async (words: string) => {
				await browser.wait(`document.querySelector("${box}") !== null`);
				await browser.type(box, words);
				await browser.click("[data-coding-session] [data-composer-send]");
			};
			const has = (action: string) => browser.wait(`document.querySelector('${pill(action)}') !== null`);
			const heard = (words: string) =>
				browser.wait(`document.querySelector("[data-transcript]")?.textContent.includes(${JSON.stringify(words)})`);

			await page.open(`/at/w/${session as string as WorkspaceId}?app=pi.coding.app`);
			const head = push(folder, "task/fix", "a");
			await say("Done?");
			await has("open-request");
			await shot("open");
			await browser.click(pill("open-request"));
			await heard("Open a pull request for this task");

			forge.write([{ repo: "o/api", number: 1, branch: "task/fix", head }]);
			await new Promise((settled) => setTimeout(settled, 3000));
			await say("And now?");
			await has("view-request");
			await shot("view");
			assert.match(await browser.text(pill("view-request")), /View #1/);
			assert.equal(
				await browser.evaluate(`document.querySelector('${pill("view-request")}').href`),
				"https://github.com/o/api/pull/1",
			);

			sh(folder, "jj", "bookmark", "track", "main@origin");
			sh(folder, "jj", "bookmark", "set", "main", "-r", "@-");
			sh(folder, "jj", "git", "push", "--bookmark", "main");
			forge.write([
				{ repo: "o/api", number: 1, branch: "task/fix", head, state: "MERGED", endedAt: new Date().toISOString() },
			]);
			// MR watch tells the session of the merge, which starts a run: the buttons go until it is answered.
			await browser.wait(
				`document.querySelector("[data-transcript]").textContent.includes("MR watch") && document.querySelectorAll("[data-transcript-answer]").length === 4`,
			);
			await has("finish-task");
			await shot("finish");
			await browser.click(pill("finish-task"));
			// A task that would lose nothing still waits for a press.
			await browser.wait(`document.querySelector("[data-tasks-finish-sheet] [data-tasks-report]") !== null`);
			await shot("sheet");
			assert.ok(existsSync(folder), "nothing is gone yet");
			await browser.click("[data-tasks-finish-sheet] [data-tasks-finish]");
			await browser.wait(`document.querySelector("[data-tasks-finished]") !== null`);
			assert.ok(!existsSync(folder));
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
