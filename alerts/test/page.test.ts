// The Alerts page in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the test is skipped.
// A headless browser has no push service to subscribe at, so the device is connected from the test.
// roam-test: service worker (the page registers the push worker)

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { Alerts, DEFAULTS } from "../contract.ts";
import { pushService } from "./push-service.ts";
import { ASK, start } from "./session.ts";

const VIEW = { width: 390, height: 844, phone: true };
const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

test("connects, tests, changes what is sent and lists it", { skip, timeout: 600_000 }, async () => {
	process.env.PI_ALERTS_TICK_MS = "500";
	process.env.PI_ALERTS_LOOKING_MS = "20000";
	const dir = await mkdtemp(join(tmpdir(), "pi-alerts-page-"));
	const push = await pushService();
	const plugins = [...(await installed(dir, ["alerts"])), TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	try {
		await server.host.root(async (root) => {
			const vault = (await root.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", root));
		}, context);
		await page.open("/?app=natsume.alerts.app");
		await browser.wait('document.body.innerText.includes("No device gets alerts yet.")');
		await browser.wait('document.querySelector("[data-alerts-connect]")?.disabled === false');
		await browser.wait('navigator.serviceWorker.getRegistration("/_alerts/").then((found) => !!found?.active)');
		await looks(page, "/tmp/pi-alerts", "empty", VIEW);

		await (await server.client(page.as, context)).root(async (ctx) => {
			await (await ctx.get(Alerts, {})).connect(push.device, ctx);
		}, context);
		await browser.wait('document.querySelector("[data-alerts-device=iPhone]") !== null');
		await browser.click("[data-alerts-test]");
		await browser.wait('document.querySelector("[data-alerts-sent]") !== null');
		assert.equal(push.got[0]?.body, "This is a test alert");
		await browser.click("[data-alerts-switch=longRuns]");
		await browser.wait('document.querySelector("[data-alerts-field=minutes]") !== null');
		await browser.click("[data-alerts-switch=quiet]");
		await browser.wait('document.querySelector("[data-alerts-field=from]") !== null');
		await browser.type("[data-alerts-field=delay]", "0");
		await browser.click("[data-alerts-save]");
		await browser.wait('document.querySelector("[data-alerts-save]").disabled');
		await looks(page, "/tmp/pi-alerts", "connected", VIEW);
		// A session on the screen: its question isn't sent while the page shows it, and is once it doesn't.
		await (await server.client(page.as, context)).root(async (ctx) => {
			await (await ctx.get(Alerts, {})).configure({ ...DEFAULTS, delaySeconds: 15 }, ctx);
		}, context);
		const session = await start(server, page.as, "Watched", [ASK, "Done."]);
		await page.open(`/at/w/${session}`);
		await browser.wait('document.body.innerText.includes("SECRET-QUESTION?")');
		await sleep(30_000);
		await browser.screenshot("/tmp/pi-alerts/session.png");
		await browser.screenshot("/tmp/pi-alerts/session.png");
		assert.equal(push.got.length, 1, "looked at");
		await page.open("/?app=natsume.alerts.app");
		for (let left = 1200; push.got.length < 2; left--) {
			assert.ok(left > 0, "never: after looking away");
			await sleep(50);
		}
		assert.equal(push.got[1]?.title, "Watched");

		await browser.wait('document.querySelector("[data-alerts-device=iPhone]") !== null');
		await browser.click("[data-alerts-device=iPhone]");
		await browser.wait('document.querySelector("[data-alerts-device]") === null');
	} finally {
		await page.close(context);
		push.close();
		await rm(dir, { recursive: true, force: true });
	}
});
