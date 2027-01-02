// The settings of the Autocompact defaults in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { looks } from "../../tasks/test/looks.ts";
import { skip, VIEW } from "../../tasks/test/page.ts";
import { AutocompactDefaultsKind } from "../contract.ts";

const IDLE = "[data-autocompact-idle] [role=checkbox]";

test("a person turns on that idle conversations are compacted", { skip, timeout: 120_000 }, async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-autocompact-page-"));
	const page = await openPage({ plugins: await installed(dir, ["autocompact"]), as: owner, viewport: VIEW }, context);
	const { browser, server } = page;
	const is = (on: boolean) => browser.wait(`document.querySelector("${IDLE}[aria-checked=${on}]") !== null`);
	try {
		const { thing, pi } = await server.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: AutocompactDefaultsKind.name })).thing;
			return {
				thing: await until(seeded, (id) => id !== "", within("the defaults", ctx)),
				pi: await (await ctx.get(Things, {})).pi({}, ctx),
			};
		}, context);
		await page.open(`/at/w/${pi}/t/${thing}/settings`);
		await is(false);
		await looks(page, "/tmp/pi-autocompact", "off", VIEW);
		await browser.click(IDLE);
		await is(true);
		await browser.evaluate("location.reload()");
		await is(true);
		await looks(page, "/tmp/pi-autocompact", "on", VIEW);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
