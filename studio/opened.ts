// What a press unfolds at the foot of the sidebar comes in sight: without it only a chevron turned, as its rows lay under
// the edge. The list goes up as far as they need, and never so far that what was pressed goes out.
import { type RefObject, useEffect } from "react";

/** What the list's edge fades over. */
const FADE = 24;
/** How long its rows may take to come. */
const COMING_MS = 1500;

export function useOpenedInSight(list: RefObject<HTMLElement | null>): void {
	useEffect(() => {
		const root = list.current;
		if (root === null) return;
		let done: (() => void) | undefined;
		const pressed = ({ target }: Event) => {
			const fold = target instanceof Element ? target.closest('button[aria-expanded="false"]') : null;
			if (fold === null) return;
			done?.();
			const level = root.getBoundingClientRect().height;
			const grown = new ResizeObserver(() => {
				if (fold.getAttribute("aria-expanded") !== "true") return;
				const more = root.getBoundingClientRect().height - level;
				if (more > 0) show(fold, more);
			});
			grown.observe(root);
			const end = setTimeout(() => done?.(), COMING_MS);
			done = () => {
				clearTimeout(end);
				grown.disconnect();
			};
			// Whoever moves the list meanwhile knows better.
			for (const name of ["wheel", "touchmove"]) root.addEventListener(name, done, { once: true, passive: true });
		};
		// Before the press is done with, as it is what says whether it was folded.
		root.addEventListener("click", pressed, { capture: true });
		return () => {
			done?.();
			root.removeEventListener("click", pressed, { capture: true });
		};
	}, [list]);
}

/** Brings the `more` under `fold` in sight. */
function show(fold: Element, more: number): void {
	const scroller = scrollerOf(fold);
	if (scroller === null) return;
	const [row, seen] = [fold.getBoundingClientRect(), scroller.getBoundingClientRect()];
	const by = Math.min(row.bottom + more + FADE - seen.bottom, row.top - seen.top);
	if (by <= 0) return;
	const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
	scroller.scrollBy({ top: by, behavior: still ? "auto" : "smooth" });
}

function scrollerOf(inner: Element): Element | null {
	for (let at = inner.parentElement; at !== null; at = at.parentElement)
		if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
	return null;
}
