// Screenshots of what a page shows, narrow and wide, in light and in dark, to look at.

import type { OpenedPage } from "@earendil-works/pi-roam/v1/testing";

const PHONE = { width: 390, height: 844, phone: true };
const DESKTOP = { width: 1280, height: 900, phone: false };

/** Pi draws the page anew when its width changes: a click before then is lost with the button it was aimed at. */
const drawn = () => new Promise((resolve) => setTimeout(resolve, 300));

/** Saves them as `<folder>/<name>-<size>-<scheme>.png`, and goes back to the size the page had. */
export async function looks({ browser }: OpenedPage, folder: string, name: string, back: typeof PHONE): Promise<void> {
	for (const [size, viewport] of [["narrow", PHONE] as const, ["wide", DESKTOP] as const]) {
		await browser.size(viewport);
		for (const scheme of ["dark", "light"] as const) {
			await browser.colorScheme(scheme);
			await drawn();
			await browser.screenshot(`${folder}/${name}-${size}-${scheme}.png`);
		}
	}
	await browser.size(back);
	await drawn();
}
