// Workers under their coordinator in the coding app's sidebar, in a real browser.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { clone } from "./clones.ts";
import { installed } from "./installed.ts";
import { looks } from "./looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "./page.ts";
import { conversationOf } from "./sessions.ts";

const OTHER = "Another project";

/**
 * The sidebar's rows a person sees, top to bottom: `name` at the sidebar's edge, `. name` one step in, `. . name` two.
 * A pinned one has `^` before it. Left out: the other project, which may stand above Tasks or below.
 */
const SEEN = `(() => {
	const rows = [...document.querySelectorAll("[data-coding-row]")]
		.filter((row) => row.getClientRects().length > 0 && row.textContent !== "${OTHER}");
	const start = (row) => {
		let line = row.parentElement;
		while (parseFloat(getComputedStyle(line).paddingInlineStart) === 0) line = line.parentElement;
		return parseFloat(getComputedStyle(line).paddingInlineStart);
	};
	const steps = [...new Set(rows.map(start))].sort((a, b) => a - b);
	return rows.map((row) => (row.closest("[data-coding-pinned]") === null ? "" : "^") +
		". ".repeat(steps.indexOf(start(row))) + row.querySelector("[data-coding-row-name]").textContent).join("\\n");
})()`;

/** Waits until the sidebar shows `rows`, and says what it shows when it never does. */
async function shows({ browser }: OpenedPage, rows: readonly string[]): Promise<void> {
	const wanted = rows.join("\n");
	for (let tries = 0; tries < 100; tries++) {
		if ((await browser.evaluate<string>(SEEN)) === wanted) return;
		await new Promise((again) => setTimeout(again, 200));
	}
	assert.equal(await browser.evaluate<string>(SEEN), wanted);
}

/** Chooses `action` in the menu of the row of `workspace` that a person sees. */
async function choose({ browser }: OpenedPage, workspace: string, action: string): Promise<void> {
	await browser.evaluate(`[...document.querySelectorAll("[data-coding-row='${workspace}']")]
		.find((row) => row.getClientRects().length > 0)
		.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 200 }))`);
	await browser.click(`[data-coding-action='${action}']`);
	await browser.wait(`document.querySelector("[data-coding-action]") === null`);
}

/** Pictures of the sidebar: beside the session, and in a phone's drawer. */
async function pictures(page: OpenedPage, name: string): Promise<void> {
	const { browser } = page;
	await looks(page, "/tmp/pi-tasks", name, PHONE);
	await browser.click('[aria-label="Projects and sessions"]');
	for (const scheme of ["dark", "light"] as const) {
		await browser.colorScheme(scheme);
		await new Promise((drawn) => setTimeout(drawn, 500));
		await browser.screenshot(`/tmp/pi-tasks/${name}-drawer-${scheme}.png`);
	}
	await browser.escape();
	await browser.size(VIEW);
}

test("workers stand under their coordinator in the sidebar", { skip, timeout: 240_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-rail-")));
	const page = await opened(dir);
	const { browser, server } = page;
	try {
		const api = clone(dir, "api");
		const workers = ["one", "two"].map((name) => ({ name, sources: [api], prompt: `Do ${name}.` }));
		const start = callAnswer("codemode", {
			code: `return await tools.natsume__tasks__tasks__start_workers(${JSON.stringify({ why: "Two parts.", workers })})`,
		});
		// The first offered model is the workers'.
		await provider(page, ["Done."], "Faux");
		const made = await provider(page, [start, "Noted."], "Boss");
		let session = "";
		await asOwner(dir, page, async (tasks, ctx) => {
			await tasks.create({ name: "Alone", prompt: "", sources: [api] }, ctx);
			({ session } = await tasks.create({ name: "Upgrade", prompt: "", sources: [api] }, ctx));
		});
		const asServer = server.host.root.bind(server.host);
		const project = await asServer(
			async (ctx) => (await ctx.get(Workspace, { workspace: session as WorkspaceId })).info.value.parent!,
			context,
		);
		const by = { kind: "person", person: page.as.person } as const;
		await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const [pi, input] = [await things.pi({}, ctx), { folder: dir }];
			await makeWorkspace(things, Project, { workspace: pi, name: OTHER, input, by }, ctx);
			await makeWorkspace(things, Project, { workspace: project, name: "A folder", input, by }, ctx);
			await makeWorkspace(things, SessionWorkspace, { workspace: project, name: "No task", input: {}, by }, ctx);
		}, context);

		// Before it has workers, all of the project shows, once.
		await page.open("/?app=natsume.tasks.app");
		await browser.click(`[aria-label="Open Upgrade"]`);
		await shows(page, ["Tasks", ". No task", ". Upgrade", ". Alone", ". A folder"]);
		const others = `[...document.querySelectorAll("[data-coding-row]")]
			.filter((row) => row.getClientRects().length > 0 && row.textContent === "${OTHER}").length`;
		assert.equal(await browser.evaluate(others), 1);

		// It gets them while the sidebar shows it.
		await asOwner(dir, page, async (_tasks, ctx) => {
			const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session as never, ctx, model), "send")!;
			await feed.submit({ parts: ["Split it."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});
		await browser.click("[data-tasks-workers-request] [data-tasks-allow]");
		await browser.wait(`${SEEN}.split("upgrade-").length === 3`);
		await browser.wait('document.querySelector("[data-session-mark=working]") === null');
		const rest = [". No task", ". Alone", ". A folder"];
		const seen = (await browser.evaluate<string>(SEEN)).split("\n");
		const both = seen.filter((row) => row.includes("upgrade-"));
		assert.deepEqual([...both].sort(), [". . upgrade-one", ". . upgrade-two"]);
		await shows(page, ["Tasks", ". Upgrade", ...both, ...rest]);
		await pictures(page, "rail");

		// The fold hides them, also after a reload.
		const fold = `[data-tasks-rail] [data-coding-fold='${session}']`;
		await browser.click(fold);
		await shows(page, ["Tasks", ". Upgrade", ...rest]);
		// At rest too it says that it has some: the pointer goes elsewhere.
		await browser.click("[data-composer]");
		assert.ok(await browser.evaluate(`document.querySelector("${fold} svg").getClientRects().length > 0`));
		await pictures(page, "rail-folded");
		await page.open(`/at/w/${session}`);
		await shows(page, ["Tasks", ". Upgrade", ...rest]);
		await browser.click(fold);
		await shows(page, ["Tasks", ". Upgrade", ...both, ...rest]);

		// Pinned, it shows in both places: its workers keep it above them.
		await choose(page, session, "pi.coding.pin");
		await shows(page, ["^Upgrade", "Tasks", ". Upgrade", ...both, ...rest]);
		await choose(page, session, "pi.coding.unpin");
		await shows(page, ["Tasks", ". Upgrade", ...both, ...rest]);

		// Put away by hand, it leaves them on their own.
		await choose(page, session, "pi.coding.archive");
		await browser.wait(`!${SEEN}.includes("Upgrade")`);
		const left = (await browser.evaluate<string>(SEEN)).split("\n").filter((row) => row.includes("upgrade-"));
		assert.deepEqual([...left].sort(), [". upgrade-one", ". upgrade-two"]);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

test("someone who may not see the tasks has Pi's own list", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-rail-")));
	const plugins = [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER];
	let session = "";
	const as: Parameters<typeof openPage>[0]["as"] = async (server) => {
		const me = await owner(server, context);
		await asOwner(dir, { server, as: me } as OpenedPage, async (tasks, ctx) => {
			({ session } = await tasks.create({ name: "Upgrade", prompt: "", sources: [clone(dir, "api")] }, ctx));
		});
		const project = await server.host.root(
			async (ctx) => (await ctx.get(Workspace, { workspace: session as WorkspaceId })).info.value.parent!,
			context,
		);
		return person(server, { name: "Leo", in: [project] }, context);
	};
	const page = await openPage({ plugins, viewport: VIEW, as }, context);
	try {
		await page.open(`/at/w/${session}`);
		await shows(page, ["Tasks", ". Upgrade"]);
		assert.equal(await page.browser.evaluate('document.querySelector("[data-tasks-rail]")'), null);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
