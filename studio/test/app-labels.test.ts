// On a desktop every app in the title bar has its name under its icon. SHOTS=<folder> keeps a picture.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

type Entry = {
	readonly title: string;
	readonly said: string;
	readonly below: boolean;
	readonly inside: boolean;
	readonly cut: boolean;
	readonly underlined: boolean;
};

describe("The apps in the title bar, on a desktop", { skip: BROWSER_SKIP }, () => {
	it("each have their name under their icon", async () => {
		const page = await openPage(
			{ plugins: [ROOT, TEST_MODEL_PROVIDER], leaveOut: ["onboarding"], as: owner, viewport: DESKTOP },
			context,
		);
		const b = page.browser;
		try {
			await page.open("/");
			await b.wait(`document.querySelector("[data-studio-apps] [data-studio-global]") !== null`);
			const entries = await b.evaluate<readonly Entry[]>(`
				[...document.querySelectorAll("[data-studio-apps] a")].map((link) => {
					const icon = link.querySelector("svg").getBoundingClientRect();
					const label = link.querySelector("[data-studio-app-name]");
					const words = label?.getBoundingClientRect();
					const bar = link.closest("[data-title-bar]").getBoundingClientRect();
					return {
						title: link.title,
						said: label?.textContent ?? "",
						below: words !== undefined && words.height > 0 && words.top >= icon.bottom,
						inside: words !== undefined && words.bottom <= bar.bottom && link.getBoundingClientRect().height <= bar.height,
						cut: label !== null && label.scrollWidth > label.clientWidth,
						underlined: getComputedStyle(link).textDecorationLine !== "none",
					};
				})
			`);
			if (process.env.SHOTS !== undefined) await b.screenshot(`${process.env.SHOTS}/app-labels.png`);
			assert.ok(entries.length > 2, `${entries.length} entries`);
			for (const { title, ...seen } of entries)
				assert.deepEqual(seen, { said: title, below: true, inside: true, cut: false, underlined: false }, title);
		} finally {
			await page.close(context);
		}
	});
});
