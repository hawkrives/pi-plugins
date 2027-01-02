// Web addresses in a person's own message are links, on the page and in the words alone. The page's part is skipped without
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; STUDIO_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { addressesIn } from "../address-in.ts";
import { chat } from "./chat-foot-world.ts";

const found = (text: string) => addressesIn(text).map(({ from, to }) => text.slice(from, to));

it("finds the web addresses in a message, and none in its code", () => {
	assert.deepEqual(found("https://a.com"), ["https://a.com"]);
	assert.deepEqual(found("See https://a.com/x?y=1#z. And (http://localhost:3000), too"), [
		"https://a.com/x?y=1#z",
		"http://localhost:3000",
	]);
	assert.deepEqual(found("https://en.wikipedia.org/wiki/Pi_(letter)"), ["https://en.wikipedia.org/wiki/Pi_(letter)"]);
	assert.deepEqual(found("[words](https://a.com/b)"), ["https://a.com/b"]);
	assert.deepEqual(found("a.com, www.a.com, URL=https://a.com, https://, file:///x"), []);
	assert.deepEqual(found("`curl https://a.com` and ``https://b.com`` then https://c.com"), ["https://c.com"]);
	assert.deepEqual(found("```sh\ncurl https://a.com\n```\nhttps://b.com\n```\nhttps://c.com"), ["https://b.com"]);
});

const TEXT = "[data-main-foot] [data-message]";
const SAID =
	"See https://example.com/a/rather/long/way/to/a/page?with=words&and=more, then `https://code.example` and https://example.org";

for (const viewport of [PHONE, DESKTOP])
	it(
		`has the addresses a person sends as links on a ${viewport.phone ? "phone" : "desktop"}`,
		{ skip: BROWSER_SKIP, timeout: 45_000 },
		async (t) => {
			const { browser, close } = await chat({ viewport, signal: t.signal });
			const last = `[...document.querySelectorAll("[data-transcript-user='own'] p")].findLast((each) => each.textContent.includes("example.org"))`;
			const links = `JSON.stringify([...(${last}?.querySelectorAll("a") ?? [])].map((each) => [each.textContent, each.target]))`;
			const wanted = JSON.stringify([
				["https://example.com/a/rather/long/way/to/a/page?with=words&and=more", "_blank"],
				["https://example.org", "_blank"],
			]);
			try {
				if (viewport.phone) await browser.click("[data-studio-write]");
				await browser.type(TEXT, SAID);
				await browser.click("[data-main-foot] [data-composer-send]:not([data-disabled], :disabled)");
				await browser.wait(`${links} === ${JSON.stringify(wanted)}`);
				assert.equal(await browser.evaluate(`${last}.textContent`), SAID);
				// What is pressed there is the link itself.
				assert.equal(
					await browser.evaluate(`(() => {
						const link = ${last}.querySelector("a:last-of-type");
						link.scrollIntoView({ block: "center" });
						const { left, top, width, height } = link.getClientRects()[0];
						return link.contains(document.elementFromPoint(left + width / 2, top + height / 2));
					})()`),
					true,
				);
				const folder = process.env.STUDIO_SHOTS;
				if (folder !== undefined)
					await browser.screenshot(join(folder, `addresses-${viewport.phone ? "phone" : "desktop"}.png`));
				// Drawn anew, as after a reload.
				await browser.evaluate("location.reload()");
				await browser.wait(`${links} === ${JSON.stringify(wanted)}`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await close();
			}
		},
	);
