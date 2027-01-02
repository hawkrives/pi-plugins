// A phone's on-screen keyboard, told to the whole page by a mark on its root: what stands at the page's foot makes way
// for it by that mark alone (`dock.module.css`, `places.module.css`), whichever field is written in. Pi has the same for
// its composer, but offers neither the measure nor a mark where no composer is, so it is measured as Pi does it
// (`plugins/transcript/keyboard.ts`): by what is seen of the page, not by which field has the focus, as a keyboard can be
// put down and leave the focus, and an outer one never comes up.
import { useEffect } from "react";

/** More than a browser's own bar coming and going, less than any keyboard. */
const KEYBOARD = 150;
/** After the foot has made way (`--studio-quick`). */
const SETTLED_MS = 220;
const SAID_MS = 50;

/**
 * `over`: it lies over the page, which Safari on an iPhone pushes up as it is; what makes way there glides, as the field
 * goes down by as much. `beside`: the page itself got shorter (Android), all at once. `left`: it was over the page.
 */
type Keyboard = "over" | "beside" | "left";

export function KeyboardMark() {
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const root = document.documentElement;
		const touch = matchMedia("(pointer: coarse)");
		// The tallest at this width: a phone turned has another. The window's own counts too, as an iPhone turned while
		// its keyboard is up shows no more than what is left.
		let width = 0;
		let tallest = 0;
		let now: Keyboard | undefined;
		let settled: ReturnType<typeof setTimeout> | undefined;
		const measure = () => {
			// In the screen's own measure, as a page zoomed in shows less of itself.
			const wide = Math.round(viewport.width * viewport.scale);
			const height = viewport.height * viewport.scale;
			if (wide !== width) tallest = 0;
			width = wide;
			tallest = Math.max(tallest, height, innerHeight);
			let next: Keyboard | undefined;
			if (touch.matches && height < tallest - KEYBOARD) next = innerHeight < tallest - KEYBOARD ? "beside" : "over";
			else if (now === "over" || now === "left") next = "left";
			if (next === now) return;
			now = next;
			if (now === undefined) delete root.dataset.studioKeyboard;
			else root.dataset.studioKeyboard = now;
			clearTimeout(settled);
			if (now === "over") settled = setTimeout(() => keepInSight(viewport), SETTLED_MS);
		};
		measure();
		// Safari looks at a `:has()` again only when the style around it changes, which the mark does: gone from over the
		// page, Pi's composer has to have said so on itself first, or its foot stays as it was.
		let left: ReturnType<typeof setTimeout> | undefined;
		const resized = () => {
			clearTimeout(left);
			if (now === "over") left = setTimeout(measure, SAID_MS);
			else measure();
		};
		viewport.addEventListener("resize", resized);
		return () => {
			viewport.removeEventListener("resize", resized);
			clearTimeout(left);
			clearTimeout(settled);
			delete root.dataset.studioKeyboard;
		};
	}, []);
	return null;
}

/** Safari pushes the page up only as far as the field needed where it stood; without the foot it stands lower. */
function keepInSight(viewport: VisualViewport): void {
	const foot = document.activeElement?.closest("[data-main-foot]");
	if (!foot || foot.getBoundingClientRect().bottom <= viewport.offsetTop + viewport.height + 1) return;
	foot.scrollIntoView({ block: "end" });
}
