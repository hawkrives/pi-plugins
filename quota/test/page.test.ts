// The Quota page in a real browser, at a phone's size. It needs Chromium: CHROMIUM_BIN names it, and without one the
// test is skipped.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, withTicks } from "@earendil-works/pi-roam/v1";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { BoardKind } from "../contract.ts";
import { FLOWS } from "../flows.ts";
import { board } from "./board.ts";
import { fetchFrom, openRouter } from "./openrouter-stub.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test(
	"signs out of Copilot; adds OpenRouter's keys, warns of low credit, disconnects",
	{ skip, timeout: 180_000 },
	async (t) => {
		const stub = openRouter();
		const openrouter = fetchFrom(stub, globalThis.fetch);
		const quota = { premium_interactions: { entitlement: 300, remaining: 30, percent_remaining: 10 } };
		t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) =>
			String(input).includes("copilot_internal")
				? Response.json({ copilot_plan: "individual", quota_reset_date: "2030-02-01", quota_snapshots: quota })
				: openrouter(input, init),
		);
		const dir = await mkdtemp(join(tmpdir(), "pi-quota-page-"));
		const page = await openPage({ plugins: await installed(dir, ["quota"]), as: owner, viewport: VIEW }, context);
		const { browser, server } = page;
		const section = "[data-quota-service=openrouter]";
		const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
		const says = (text: string) =>
			browser.wait(`document.querySelector('${section}')?.innerText.includes(${JSON.stringify(text)})`);
		const focused = () =>
			browser.wait(
				`document.activeElement?.closest('${section}') !== null && document.activeElement.tabIndex === -1`,
			);
		const paste = async (key: string) => {
			await has(`${section} [data-quota-add] button`);
			await browser.click(`${section} [data-quota-add] button`);
			await has(`${section} input[type=password]`);
			await browser.type(`${section} input[type=password]`, key);
			await browser.evaluate(`document.querySelector('${section} input[type=password]').form.requestSubmit()`);
		};
		try {
			const id = await board(server, context);
			const attempt = await server.host.root(async (root) => {
				const signIns = await root.get(CredentialSignIns, { person: page.as.person });
				const credential = { type: "oauth", access: "a", refresh: "gh", expires: 0 };
				return signIns.hold({ flow: FLOWS.copilot, credential }, root);
			}, context);
			await (await server.client(page.as, context)).root(async (ctx) => {
				const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
				await withTicks(found, "manage")!.signIn({ service: "copilot", attempt }, ctx);
			}, context);
			await page.open("/?app=natsume.quota.app");
			await has("[data-quota-end=copilot]");
			await says("Management keys at OpenRouter");
			await looks(page, "/tmp/pi-quota", "new", VIEW);

			await browser.click("[data-quota-end=copilot]");
			await has("[data-quota-ask=copilot]");
			await browser.evaluate(
				`[...document.querySelectorAll('[data-quota-ask] button')].find((b) => b.innerText === 'Sign out').click()`,
			);
			await browser.wait('document.querySelector("[data-quota-end=copilot]") === null');
			await browser.wait('document.activeElement?.innerText === "GitHub Copilot"');

			await paste("wrong");
			await says("OpenRouter refused this key");
			await paste("api-1");
			await says("doesn't tell this key the balance");
			await says("$12.00 of $20.00 (60%)");
			await focused();
			await looks(page, "/tmp/pi-quota", "refused", VIEW);

			await paste("mgmt-1");
			await says("Low: below $5.00");
			await says("$3.42");
			await looks(page, "/tmp/pi-quota", "both", VIEW);

			await browser.type("[data-quota-low-below]", "1");
			await has("[data-quota-low-save]:not([disabled])");
			await browser.click("[data-quota-low-save]");
			await browser.wait('document.querySelector("[data-quota-low-save]") === null');
			// Typed after the 5 that was there.
			await says("Low: below $51.00");

			stub.down = true;
			await browser.click("[data-quota-refresh]");
			await says("Couldn't reach the service");
			await says("$3.42");
			await looks(page, "/tmp/pi-quota", "unreachable", VIEW);

			await browser.click("[data-quota-end=openrouter]");
			await has("[data-quota-ask=openrouter]");
			await looks(page, "/tmp/pi-quota", "ask", VIEW);
			await browser.evaluate(
				`[...document.querySelectorAll('[data-quota-ask] button')].find((b) => b.innerText === 'Disconnect').click()`,
			);
			await says("Management keys at OpenRouter");
			await focused();
			assert.deepEqual([server.errors, server.pageErrors], [[], []]);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
