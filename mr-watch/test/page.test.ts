// MR watch's part of the Tasks page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the
// test is skipped.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone, plainSession, push } from "./setup.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("shows a task's merge request and that it is ready", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-page-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const plugins = [...(await installed(dir, ["jj", "tasks", "mr-watch"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		await server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
			const thing = await until(seeded, (id) => id !== "", within("the tasks", root));
			await (await server.client(page.as, context)).root(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const tasks = withTicks(found, "manage")!;
				const folder = join(dir, "tasks");
				await tasks.configure({ roots: [join(dir, "clones")], folder, bookmark: "ann/{task}" }, ctx);
				await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx);
			}, context);
		}, context);
		const head = push(join(dir, "tasks/fix/api"), "ann/fix", "a");
		const pr = { repo: "o/api", number: 1, branch: "ann/fix", head };
		forge.write([{ ...pr, checks: "FAILURE" }]);

		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.body.innerText.includes("pipeline failed")');
		assert.match(await browser.text("[data-mr-watch]"), /api: o\/api#1 · open, pipeline failed/);
		await looks(page, "/tmp/pi-mr-watch", "failed", VIEW);

		// A session with no task watches another one: it is listed below the tasks.
		const unrelated = { ...pr, number: 7, branch: "else" };
		forge.write([{ ...pr, checks: "FAILURE" }, unrelated]);
		await server.host.root(async (root) => {
			const pi = await (await root.get(Things, {})).pi({}, root);
			const url = "https://github.com/o/api/pull/7";
			const code = `return await tools.natsume__mr_watch__watch__watch({ url: "${url}" })`;
			const script = [callAnswer("codemode", { code }), "Watching."];
			const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
			const id = await plainSession(root, pi, page.as.person, dir);
			await (await server.client(page.as, context)).root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: id, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: id, thing: idOf(AgentKind, row!)! });
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				await withTicks(agent, "configure")!.setModel({ model }, ctx);
				const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
				const conversation = await ctx.get(AgentConversation, { session: id, conversation: main });
				const send = withTicks(conversation, "send")!;
				await send.submit({ parts: ["Watch it."], whenBusy: "followUp", requestId: "w" }, ctx);
			}, context);
		}, context);
		await browser.wait('document.querySelector("[data-mr-watch-others]") !== null');
		assert.match(await browser.text("[data-mr-watch-others]"), /o\/api#7 · open, no pipeline[\s\S]*Open session/);
		await looks(page, "/tmp/pi-mr-watch", "others", VIEW);

		await browser.click("[data-mr-watch-settings] summary");
		await browser.click("[data-mr-watch-commands]");
		await looks(page, "/tmp/pi-mr-watch", "settings", VIEW);
		await browser.click("[data-mr-watch-save]");
		await browser.wait('document.querySelector("[data-mr-watch-save]").disabled');
		forge.write([{ ...pr, state: "MERGED", endedAt: new Date().toISOString() }, unrelated]);
		await browser.wait('document.querySelector("[data-mr-watch-ready]") !== null');
		await looks(page, "/tmp/pi-mr-watch", "ready", VIEW);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
