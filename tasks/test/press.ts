// A click that waits for the page to settle.

import type { OpenedPage } from "@earendil-works/pi-roam/v1/testing";

/** How long something has to stay where it is before it is clicked. */
const STILL_MS = 500;

/**
 * Clicks what `selector` matches once it can be pressed and has stayed in its place. The browser measures where it is
 * and clicks there afterwards: a page that is being built anew (its width changed) or scrolls back (a shorter tab
 * opened) in between would take the click with something else, or not at all.
 */
export async function press({ browser }: OpenedPage, selector: string): Promise<void> {
	await browser.wait(`(() => {
		const element = document.querySelector(${JSON.stringify(`${selector}:not([disabled])`)});
		const { x, y } = element?.getBoundingClientRect() ?? {};
		const last = window.lastPressed;
		if (element !== null && last?.element === element && last.x === x && last.y === y) {
			const still = performance.now() - last.since >= ${STILL_MS};
			if (still) window.lastPressed = undefined;
			return still;
		}
		window.lastPressed = { element, x, y, since: performance.now() };
		return false;
	})()`);
	await browser.click(selector);
}
