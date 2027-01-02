// The card under the app in use, in the bar.
import { type RefObject, useLayoutEffect } from "react";

/** Keeps `card` under the app in use, gliding as it changes (`bar.module.css`). */
export function useLifted(list: RefObject<HTMLElement | null>, card: RefObject<HTMLElement | null>, key: string): void {
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` is what moves it.
	useLayoutEffect(() => {
		const root = list.current;
		const lifted = card.current;
		if (root === null || lifted === null) return;
		const place = () => {
			const cell = root.querySelector<HTMLElement>("[aria-current]");
			lifted.toggleAttribute("data-on", cell !== null);
			if (cell === null) return;
			lifted.style.transform = `translateX(${cell.offsetLeft}px)`;
			lifted.style.inlineSize = `${cell.offsetWidth}px`;
		};
		place();
		const resized = new ResizeObserver(place);
		for (const cell of root.children) if (cell !== lifted) resized.observe(cell);
		return () => resized.disconnect();
	}, [list, card, key]);
}
