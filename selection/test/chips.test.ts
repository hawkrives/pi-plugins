// A file's chip in what is selected: quoted and copied by its whole path, which the page doesn't show, and as a chip again
// where it is pasted into a message box. Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { FileMention } from "../../../node_modules/@earendil-works/pi-roam/plugins/files/file-mention.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PATH = "/tmp/shop & co/src/app.ts";

it("says a file's whole path for its chip", { skip: BROWSER_SKIP, timeout: 45_000 }, async () => {
	const page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, colorScheme: "light" },
		context,
	);
	const { browser, server } = page;
	try {
		const { root, session } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const root = await things.pi({}, ctx);
			const provider = await testModelProvider(server, { workspace: root, by: page.as, script: ["Done."] }, context);
			const by = { kind: "person", person: page.as.person } as const;
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const made = await makeWorkspace(things, SessionWorkspace, { workspace: root, name: "App", input, by }, ctx);
			return { root, session: made.workspace };
		}, context);
		const file = mentionPart(FileMention, { machine: "here" as MachineId, path: PATH }, "src/app.ts");
		await server.host.root(
			async (ctx) => {
				const held = await ctx.get(AgentConversation, { session: sessionOf(session), conversation: ROOT_MAIN });
				const parts = ["Look at ", file, " and mend it."];
				await held.submit!({ parts, whenBusy: "followUp", requestId: crypto.randomUUID() }, ctx);
			},
			context,
			{ principal: page.as },
		);
		await page.open(`/w/${root}/${session}`);
		const chip = `document.querySelector("[data-transcript-user] [data-mention-copy]")`;
		await browser.wait(`${chip} !== null && document.querySelector("[data-composer-send]") !== null`);
		assert.equal(await browser.evaluate(`${chip}.innerText.includes(${JSON.stringify(PATH)})`), false);
		await browser.evaluate(`(() => {
			const set = DataTransfer.prototype.setData;
			DataTransfer.prototype.setData = function (type, value) { (window.copied ??= {})[type] = value; return set.call(this, type, value); };
		})()`);
		const press = async (way: string) => {
			await browser.evaluate(`(() => {
				getSelection().removeAllRanges();
				const range = document.createRange();
				// From letter to letter, as a drag does.
				const texts = [];
				const walker = document.createTreeWalker(${chip}.parentElement, NodeFilter.SHOW_TEXT);
				while (walker.nextNode()) texts.push(walker.currentNode);
				range.setStart(texts.find((node) => node.data.includes("Look at")), 0);
				const last = texts.findLast((node) => node.data.includes("mend it."));
				range.setEnd(last, last.data.length);
				getSelection().addRange(range);
			})()`);
			await browser.wait(`document.querySelector('[data-tung-selection][data-placed="true"]') !== null`);
			await browser.evaluate("window.copied = {}");
			await browser.click(`[data-tung-selection-way="${way}"]`);
			await browser.wait(`document.querySelector("[data-tung-selection]") === null`);
			return browser.evaluate<Record<string, string>>("window.copied");
		};
		const line = `Look at ${PATH} and mend it.`;
		for (const way of ["copy", "copy-text"]) {
			const copied = await press(way);
			assert.equal(copied["text/plain"]?.trim(), line, way);
			assert.match(copied["application/x-pi-mention-parts+json"] ?? "", /"type":"pi\.files\.file"/, way);
			if (way === "copy") assert.match(copied["text/html"] ?? "", /shop &amp; co\/src\/app\.ts/);
		}
		await press("quote");
		const box = await browser.evaluate<string>(
			`document.querySelector("[data-coding-session] [data-message]").innerText`,
		);
		assert.ok(box.includes(`> ${line}`), box);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
