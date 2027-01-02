// On a phone, Coding's list left open while another app is chosen: that app's page lies where it should, not slid
// aside as if the list were beside it; back in Coding the list is closed and the page in its place. Skipped without PI_ROAM_BROWSER_TESTS=1
// and CHROMIUM_BIN.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { homeWorld } from "./home-world.ts";

const PANE = `document.querySelector("[data-frame] > main")`;
const left = `Math.round(${PANE}.getBoundingClientRect().left)`;

it("an app chosen with Coding's list open lies in its place", { skip: BROWSER_SKIP, timeout: 60_000 }, async () => {
	const world = await homeWorld({ viewport: PHONE, beside: ["coffee"] });
	const { browser, page } = world;
	const press = (at: string) => browser.click(at);
	try {
		await page.open("/");
		await browser.wait(`document.querySelector("[data-studio-app='pi.coding.app']") !== null`);
		await press("[data-studio-app='pi.coding.app']");
		await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
		await browser.wait(`document.querySelector("[data-coding-drawer-kept][data-studio-under]") !== null`);
		await press("[data-coding-rail-open]");
		await browser.wait(`document.querySelector("[data-coding-drawer][data-open]") !== null`);
		await browser.wait(`document.documentElement.hasAttribute("data-studio-list-open") && ${left} > 100`);
		await press("[data-studio-app='tung.coffee.app']");
		await browser.wait(`document.querySelector("[data-tung-coffee]") !== null`);
		await browser.wait(`!document.documentElement.hasAttribute("data-studio-list-shown") && ${left} === 0`);
		await press("[data-studio-app='pi.coding.app']");
		// The pane and the list agree: closed, and the page in its place.
		await browser.wait(`document.querySelector("[data-coding-rail-open]")?.checkVisibility() && ${left} === 0`);
		assert.equal(await browser.evaluate(`document.querySelector("[data-coding-drawer][data-open]") !== null`), false);
		assert.deepEqual(browser.errors, []);
	} finally {
		await world.close();
	}
});
