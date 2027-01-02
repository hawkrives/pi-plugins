// What a press unfolds in a conversation stays in sight, on every browser.

/** How far under the list's upper edge the line of a long text stands, clear of where rows fade out. */
const HEAD = 40;

/**
 * Brings `unfolded`, a line and the text just unfolded under it, in sight: all of it where there is room, else from its
 * line on. At its end a conversation goes along with what grows there, and in Safari it stands on its end, so either
 * would push the line just pressed out of sight: a step up, and it stays, as when a person scrolls up.
 */
export function bringInSight(unfolded: HTMLElement): void {
	const list = unfolded.closest<HTMLElement>("[data-transcript-scroller]");
	if (list === null) return;
	const [seen, whole] = [list.getBoundingClientRect(), unfolded.getBoundingClientRect()];
	// What lies over the list's foot (a phone's row of buttons) is the room its rows keep at their end.
	const rows = list.firstElementChild ?? list;
	const under = whole.bottom - (seen.bottom - Number.parseFloat(getComputedStyle(rows).paddingBottom));
	const room = whole.top - seen.top - HEAD;
	const to = list.scrollTop + (room < 0 ? room : Math.max(0, Math.min(under, room)));
	// Pi hears it as a step of the reader's own up the page, also where nothing has to move: else it goes along to the end.
	list.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
	list.scrollTop = to;
}
