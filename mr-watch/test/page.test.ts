// MR watch's page, its view beside a session and its part of the Tasks page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the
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
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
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
/** The pane's line for the request `label`. */
const inPane = (label: string) => `[data-mr-watch-pane] [data-mr-watch-row="${label}"]`;

/** Opens the pane from the "+" menu of the session the page shows. */
async function openPane({ browser }: OpenedPage): Promise<void> {
	await browser.click("[data-coding-add]");
	await browser.click('[data-coding-add-item="natsume.mr-watch.pane"]');
	await browser.wait('document.querySelector("[data-mr-watch-pane]") !== null');
}

test("shows merge requests and who hears of them", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-page-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const plugins = [...(await installed(dir, ["jj", "tasks", "mr-watch", "pulls"])), TEST_MODEL_PROVIDER];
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
		const issue = { ...pr, number: 9, branch: "", issue: true };
		forge.write([{ ...pr, checks: "FAILURE" }, unrelated, issue]);
		await server.host.root(async (root) => {
			const pi = await (await root.get(Things, {})).pi({}, root);
			const watches = [
				{ url: "https://github.com/o/api/pull/7" },
				{ url: "https://github.com/o/api/pull/1", untilMerged: true },
				{ url: "https://github.com/o/api/issues/9" },
			];
			const code = watches
				.map((watch) => `text(await tools.natsume__mr_watch__watch__watch(${JSON.stringify(watch)}));`)
				.join("\n");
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
		// It is on Home.
		await page.open("/");
		await browser.wait('document.body.innerText.includes("MR watch")');
		await looks(page, "/tmp/pi-mr-watch", "home", VIEW);

		// MR watch's own page lists both, each with the session that hears of it.
		await page.open("/?app=natsume.mr-watch.app");
		await browser.wait("document.querySelector('[data-mr-watch-request=\"o/api#7\"]') !== null");
		assert.match(
			await browser.text('[data-mr-watch-request="o/api#1"]'),
			/pipeline failed[\s\S]*Fix[\s\S]*owner · api/,
		);
		assert.match(await browser.text('[data-mr-watch-request="o/api#7"]'), /no pipeline[\s\S]*owner/);
		await looks(page, "/tmp/pi-mr-watch", "page", VIEW);

		// Beside a session: what it watches, and how it hears of each.
		await browser.click('[aria-label="Open the session Reviewer"]');
		await browser.wait('document.querySelector("[data-coding-add]") !== null');
		await openPane(page);
		await browser.wait(`document.querySelector('${inPane("o/api#9")}') !== null`);
		assert.match(await browser.text(inPane("o/api#7")), /o\/api#7 · open, no pipeline, owner/);
		assert.match(await browser.text(inPane("o/api#1")), /open, pipeline failed, waits for it to end/);
		assert.match(await browser.text(inPane("o/api#9")), /o\/api#9 · open, watching/);
		assert.equal(
			await browser.evaluate(`document.querySelector('${inPane("o/api#7")} a').href`),
			"https://github.com/o/api/pull/7",
		);
		await browser.click(`${inPane("o/api#7")} [data-mr-watch-mute]`);
		await browser.wait(`document.querySelector('${inPane("o/api#7")}').innerText.includes("muted")`);
		await browser.click(`${inPane("o/api#7")} [data-mr-watch-mute]`);
		await browser.wait(`!document.querySelector('${inPane("o/api#7")}').innerText.includes("muted")`);
		await looks(page, "/tmp/pi-mr-watch", "pane", VIEW);
		// With the reader on, a request opens beside the session.
		const pane = await browser.evaluate<string>("location.pathname + location.search");
		await browser.click(`${inPane("o/api#7")} a`);
		await browser.wait('location.href.includes("natsume.pulls.pane") && location.href.includes("o/api/pull/7")');
		await page.open(pane);
		await browser.wait(`document.querySelector('${inPane("o/api#7")}') !== null`);
		for (const label of ["o/api#9", "o/api#1"]) {
			await browser.click(`${inPane(label)} [data-mr-watch-stop]`);
			await browser.wait('document.querySelector("[data-mr-watch-ask]") !== null');
			// No `looks` here: a change of width draws the session's area anew, which shuts the popover.
			await browser.screenshot(`/tmp/pi-mr-watch/pane-stop-${label.at(-1)}.png`);
			await browser.click("[data-mr-watch-ask] button:last-of-type");
			await browser.wait(`document.querySelector('${inPane(label)}') === null`);
			// What had the focus is gone, so the pane takes it.
			await browser.wait('document.activeElement.hasAttribute("data-mr-watch-pane")');
		}
		const session = await browser.evaluate<string>("location.pathname + location.search");
		await page.open("/?app=natsume.mr-watch.app");
		await browser.wait("document.querySelector('[data-mr-watch-request=\"o/api#7\"]') !== null");

		const seventh = '[data-mr-watch-request="o/api#7"]';
		await browser.click(`${seventh} [data-mr-watch-mute]`);
		await browser.wait(`document.querySelector('${seventh}').innerText.includes("muted")`);
		await browser.click(`${seventh} [data-mr-watch-stop]`);
		await browser.wait('document.querySelector("[data-mr-watch-ask]") !== null');
		// Nor here: back at the phone's width the popover is where it was on the wide page, and the phone zooms out to it.
		await browser.screenshot("/tmp/pi-mr-watch/stop.png");
		await browser.click("[data-mr-watch-ask] button:last-of-type");
		await browser.wait(`document.querySelector('${seventh}') === null`);

		await browser.click("[data-mr-watch-settings] summary");
		await browser.click("[data-mr-watch-commands]");
		await looks(page, "/tmp/pi-mr-watch", "settings", VIEW);
		await browser.click("[data-mr-watch-save]");
		await browser.wait('document.querySelector("[data-mr-watch-save]").disabled');
		forge.write([{ ...pr, state: "MERGED", endedAt: new Date().toISOString() }, unrelated]);
		await browser.wait('document.querySelector("[data-mr-watch-request]").innerText.includes("merged")');
		await page.open("/?app=natsume.tasks.app");
		await browser.wait('document.querySelector("[data-mr-watch-ready]") !== null');
		await looks(page, "/tmp/pi-mr-watch", "ready", VIEW);
		assert.deepEqual(browser.errors, []);

		// A session that watches nothing says so, and how to change that.
		await page.open(session);
		await browser.wait('document.querySelector("[data-mr-watch-pane]") !== null');
		await browser.wait('document.querySelector("[data-mr-watch-pane]").innerText.includes("Ask its agent")');
		await looks(page, "/tmp/pi-mr-watch", "pane-empty", VIEW);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("tells someone who may not see watches so, beside a session", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-page-")));
	const plugins = await installed(dir, ["jj", "tasks", "mr-watch"]);
	let session = "";
	const page = await openPage(
		{
			plugins,
			viewport: VIEW,
			as: async (server) => {
				const me = await owner(server, context);
				session = await server.host.root(async (root) => {
					const pi = await (await root.get(Things, {})).pi({}, root);
					return await plainSession(root, pi, me.person, dir);
				}, context);
				return await person(server, { name: "Leo", in: [session as WorkspaceId] }, context);
			},
		},
		context,
	);
	try {
		await page.open(`/at/w/${session}`);
		await page.browser.wait('document.querySelector("[data-coding-add]") !== null');
		await openPane(page);
		await page.browser.wait('document.querySelector("[data-mr-watch-pane]").innerText.includes("Not available")');
		await looks(page, "/tmp/pi-mr-watch", "pane-guest", VIEW);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
