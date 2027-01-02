// The Dreaming page in a real browser, narrow and wide. It needs Chromium: CHROMIUM_BIN names it, and without one the
// test is skipped.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { DreamingKind } from "../contract.ts";
import { mementoStub, modelStub } from "./stubs.ts";
import { asServer, piOf, say, sessionIn, stubProvider } from "./world.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("sets dreaming up, runs a night and shows it", { skip, timeout: 180_000 }, async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-dreaming-page-"));
	const memento = await mementoStub("t");
	const tokenFile = join(dir, "token");
	await writeFile(tokenFile, "t");
	const model = await modelStub((system, input) => {
		if (system.includes("pick out facts")) {
			const fact = { fact: "Backups run at 02:00.", source: input.sessions[0].session, search: ["backup"] };
			return JSON.stringify({ facts: [fact] });
		}
		const change = {
			kind: "create",
			path: "/systems/laptop-backups.md",
			title: "Laptop backups",
			type: "system",
			description: "When the laptop is backed up.",
			body: "Backups of the laptop run nightly at 02:00 to the NAS.\n\nAs said on 2027-01-02.",
			reason: "The person said when backups run.",
			facts: ["F1"],
		};
		return JSON.stringify({ changes: [change, { ...change, path: "/skills/evil.md" }] });
	});
	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas", "dreaming"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser } = page;
	const press = async (selector: string) => {
		await browser.wait(`document.querySelector('${selector}:not([disabled])') !== null`);
		await browser.click(selector);
	};
	try {
		await page.open("/?app=natsume.dreaming.app");
		await browser.wait('document.querySelector("[data-dreaming-place=Pi]") !== null');
		await looks(page, "/tmp/pi-dreaming", "new", VIEW);
		// Not set up yet: it opens at the settings.
		assert.equal(await browser.text("[data-dreaming-tab][aria-selected=true]"), "Settings");
		await press("[data-dreaming-on]");
		await press("[data-dreaming-place=Pi]");
		await browser.type('[data-dreaming-field="mementoUrl"]', memento.url);
		await browser.type('[data-dreaming-field="tokenFile"]', tokenFile);
		await press("[data-dreaming-review-loose]");
		// What was typed is still there after a look at another tab.
		await press("[data-dreaming-tab=memory]");
		await browser.wait('document.querySelector("[data-dreaming-run]")?.disabled');
		assert.match(await browser.text("[data-dreaming-runs]"), /Choose a model/);
		await looks(page, "/tmp/pi-dreaming", "memory-new", VIEW);
		await press("[data-dreaming-tab=settings]");
		await browser.wait(
			`document.querySelector('[data-dreaming-field="mementoUrl"]').value === ${JSON.stringify(memento.url)}`,
		);
		await press("[data-dreaming-save]");
		await browser.wait('document.querySelector("[data-dreaming-save][disabled]") !== null');
		await looks(page, "/tmp/pi-dreaming", "set", VIEW);

		// A model, chosen from elsewhere, and something said.
		const { server } = page;
		const person = page.as;
		const provider = await stubProvider(server, model.url);
		const pi = await piOf(server);
		const faux = await testModelProvider(server, { workspace: pi, by: person, script: ["Noted."] }, context);
		const work = await sessionIn(server, person.person, "Work", dir);
		await (await server.client(person, context)).root(async (ctx) => {
			const thing = await asServer(server, async (root) => {
				const seeded = (await root.get(OneThing, { kind: DreamingKind.name })).thing;
				return until(seeded, (id) => id !== "", within("the thing", root));
			});
			const found = await ctx.get(DreamingKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const manage = withTicks(found, "manage")!;
			const settings = await until(manage.settings, (now) => now.on, within("saved", ctx));
			const choice = { provider, model: ids.model("stub-1"), thinking: "off" } as const;
			await manage.configure({ ...settings, places: [...settings.places, work.project], model: choice }, ctx);
			await say(ctx, work.session, faux, "Backups run nightly at 02:00.");
			await until(manage.board, (now) => now.queued >= 2, within("the queue", ctx));
		}, context);
		await browser.wait('document.querySelector("[data-dreaming-place=Work]") !== null');
		await press("[data-dreaming-tab=memory]");
		await press("[data-dreaming-preview]");
		await browser.wait('document.querySelector("[data-dreaming-previewed]") !== null');
		assert.match(await browser.text("[data-dreaming-previewed]"), /laptop-backups/);
		assert.match(await browser.text("[data-dreaming-found]"), /Backups run at 02:00\./);
		// No idea yet: a review's preview has nothing to ask the model.
		await press("[data-dreaming-tab=ideas]");
		await press("[data-dreaming-review-preview]");
		await browser.wait('document.querySelector("[data-dreaming-reviewed=preview]") !== null');
		await looks(page, "/tmp/pi-dreaming", "ideas", VIEW);
		// The address keeps the tab.
		await browser.evaluate("location.reload()");
		await browser.wait('document.querySelector("[data-dreaming-tab=ideas][aria-selected=true]") !== null');
		await browser.wait('document.querySelector("[data-dreaming-reviewed=preview]") !== null');
		await press("[data-dreaming-tab=memory]");
		await press("[data-dreaming-run]");
		await browser.wait('document.querySelector("[data-dreaming-night=done]") !== null');
		assert.match(await browser.text("[data-dreaming-nights]"), /Laptop backups/);
		assert.equal(memento.proposals.length, 1);
		await looks(page, "/tmp/pi-dreaming", "night", VIEW);
		await press("[data-dreaming-tab=settings]");
		// Set up by now: what is set once is folded away.
		const folded = 'document.querySelector("[data-dreaming-fold=memento]").open';
		assert.equal(await browser.evaluate(folded), false);
		await press("[data-dreaming-fold=memento] summary");
		assert.equal(await browser.evaluate(folded), true);
		await press("[data-dreaming-fold=memento] summary");
		for (const [name, width, phone] of [["narrow", 390, true] as const, ["wide", 1280, false] as const]) {
			await browser.size({ width, height: 2400, phone });
			await new Promise((drawn) => setTimeout(drawn, 1000));
			await browser.screenshot(`/tmp/pi-dreaming/whole-${name}.png`);
		}
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
		await memento.close();
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
