// On a desktop every app in the title bar has its name under its icon. SHOTS=<folder> keeps a picture.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { installedForFile } from "../../tasks/test/installed.ts";

const PLUGINS = await installedForFile(["studio"]);

type Entry = {
	readonly title: string;
	readonly said: string;
	readonly below: boolean;
	readonly inside: boolean;
	readonly cut: boolean;
	readonly underlined: boolean;
};

/** What each entry of the bar shows, and where. */
const ENTRIES = `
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
			`;

describe("The apps in the title bar, on a desktop", { skip: BROWSER_SKIP }, () => {
	it("each have their name under their icon", async () => {
		const page = await openPage(
			{ plugins: [...PLUGINS, TEST_MODEL_PROVIDER], leaveOut: ["onboarding"], as: owner, viewport: DESKTOP },
			context,
		);
		const b = page.browser;
		try {
			const heights: Record<string, number> = {};
			await page.open("/");
			// Coding and what is opened from it share the bar's row with their views, which Pi lays out its own way.
			for (const at of ["pi.coding.app", "inbox", "home"]) {
				const link = at === "pi.coding.app" ? `[data-studio-app="${at}"]` : `[data-studio-global="${at}"]`;
				await b.wait(`document.querySelector("[data-studio-apps] [data-studio-global]") !== null`);
				if (at === "home") await page.open("/");
				else await b.click(link);
				if (at !== "home") await b.wait(`document.querySelector('${link}[aria-current]') !== null`);
				await b.wait(`document.querySelector("[data-studio-apps] [data-studio-global]") !== null`);
				const entries = await b.evaluate<readonly Entry[]>(ENTRIES);
				heights[at] = await b.evaluate<number>(
					`document.querySelector("[data-title-bar]").getBoundingClientRect().height`,
				);
				if (process.env.SHOTS !== undefined) await b.screenshot(`${process.env.SHOTS}/app-labels-${at}.png`);
				assert.ok(entries.length > 2, `${entries.length} entries`);
				for (const { title, ...seen } of entries)
					assert.deepEqual(
						seen,
						{ said: title, below: true, inside: true, cut: false, underlined: false },
						`${title}, on ${at}`,
					);
			}
			assert.deepEqual(heights, { "pi.coding.app": heights.home, inbox: heights.home, home: heights.home });
		} finally {
			await page.close(context);
		}
	});
});
