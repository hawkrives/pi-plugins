// One card under the row in use, which glides to the next one instead of going out here and coming on there. The rows
// are Pi's, so it finds the one in use by the mark Pi puts on it and follows the list as it folds and grows.
import { type RefObject, useLayoutEffect, useRef } from "react";

const IN_USE = "[data-active], [aria-current='page']";

export function useGlide(list: RefObject<HTMLElement | null>): RefObject<HTMLSpanElement | null> {
	const card = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const root = list.current;
		const lifted = card.current;
		if (root === null || lifted === null) return;
		let shown = false;
		let last = "";
		const place = () => {
			const row =
				root.querySelector(IN_USE)?.closest<HTMLElement>("[class*='_rail_line']") ??
				root.querySelector<HTMLElement>("[data-studio-new][data-in-use]");
			if (row === null) {
				lifted.removeAttribute("data-on");
				shown = false;
				last = "";
				return;
			}
			const box = row.getBoundingClientRect();
			const from = root.getBoundingClientRect();
			// A list not laid out (a closed drawer, a collapsed sidebar) says nothing.
			if (box.height === 0) return;
			const at = `translateY(${box.top - from.top}px)`;
			const next = `${at} ${box.height}`;
			if (next === last && shown) return;
			// The first time it is simply there; a slide from nowhere would say something moved.
			if (!shown) lifted.setAttribute("data-still", "");
			lifted.style.transform = at;
			lifted.style.blockSize = `${box.height}px`;
			lifted.setAttribute("data-on", "");
			if (!shown) {
				lifted.getBoundingClientRect();
				lifted.removeAttribute("data-still");
			}
			shown = true;
			last = next;
		};
		place();
		const changed = new MutationObserver(place);
		changed.observe(root, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["data-active", "aria-current", "data-in-use"],
		});
		const resized = new ResizeObserver(place);
		resized.observe(root);
		return () => {
			changed.disconnect();
			resized.disconnect();
		};
	}, [list]);
	return card;
}
