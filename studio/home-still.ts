// Home's list stays where it is while a person is at it: what comes, goes or changes places meanwhile takes its place a
// moment after they left off, so nobody presses the row that has just come under their finger. What a row says is always
// the newest.
import { type PointerEvent, type MouseEvent as Press, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Entry, Group } from "./agenda.ts";

export type Shown = readonly { readonly group: Group; readonly entries: readonly Entry[] }[];

/** A person who neither moved nor scrolled for so long (ms) is at rest. */
const REST = 1200;
/** Who presses this soon (ms) after rows changed places meant what stood there before. */
const LATE = 350;

/** `now` as it may stand: in the places of `stood`, but for what only follows at its end. */
export function placed(now: Shown, stood: Shown): Shown {
	if (follows(now, stood)) return now;
	const newest = new Map(now.flatMap(({ entries }) => entries.map((entry) => [entry.key, entry])));
	return stood.map(({ group, entries }) => ({
		group,
		entries: entries.map((entry) => newest.get(entry.key) ?? entry),
	}));
}

/** Whether every row of `stood` has its place in `now`. */
export function follows(now: Shown, stood: Shown): boolean {
	const next = places(now);
	return places(stood).every((key, at) => next[at] === key);
}

/** What stands under each other. A group's name takes room as a row does, and one that is alone has none. */
const places = (shown: Shown) =>
	shown.flatMap(({ group, entries }) => [`${group} ${shown.length > 1}`, ...entries.map(({ key }) => key)]);

/** `drawn`: whether the list is there to press yet. */
export function useStill(now: Shown, drawn: boolean) {
	const [busy, setBusy] = useState(false);
	const stood = useRef(now);
	const shown = busy && drawn ? placed(now, stood.current) : now;
	const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
	/** Where rows stood before they last changed places, and when that was. */
	const moved = useRef<{ readonly from: readonly string[]; readonly at: number }>(undefined);
	const late = useRef(false);
	const there = useRef(false);
	const at = useCallback(() => {
		clearTimeout(rest.current);
		rest.current = setTimeout(() => setBusy(false), REST);
		setBusy(true);
	}, []);
	useLayoutEffect(() => {
		if (there.current && !follows(shown, stood.current))
			moved.current = { from: places(stood.current), at: performance.now() };
		stood.current = shown;
		there.current = drawn;
	}, [shown, drawn]);
	useLayoutEffect(() => {
		// The page scrolls in a box of its own, which tells nobody around it.
		addEventListener("scroll", at, { capture: true, passive: true });
		return () => {
			removeEventListener("scroll", at, { capture: true });
			clearTimeout(rest.current);
		};
	}, [at]);
	return {
		shown,
		/** They asked for more themselves, and have it at once. */
		loosen: () => setBusy(false),
		/** For the element around the rows. */
		hands: {
			onPointerMove: at,
			onPointerDownCapture: ({ target }: PointerEvent) => {
				const key = (target as Element).closest<HTMLElement>("[data-studio-card]")?.dataset.studioCard ?? "";
				const last = moved.current;
				late.current =
					last !== undefined &&
					performance.now() - last.at < LATE &&
					last.from.indexOf(key) !== places(stood.current).indexOf(key);
				at();
			},
			onClickCapture: (press: Press) => {
				if (!late.current) return;
				late.current = false;
				press.preventDefault();
				press.stopPropagation();
			},
		},
	};
}
