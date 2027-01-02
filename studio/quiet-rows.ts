// The rows of a conversation on the page, kept as calm as `quiet-rules.ts` says: what each holds is read from the marks
// on it, Pi's own and those of our quiet lines, and which take no room, and which are one, is put on them for
// `quiet.module.css`. Pi draws a conversation as a flat list of rows and lets a plugin draw only its own, so this is the
// one place that looks at all of them. Settled before the page is painted: nothing comes or goes. Where Pi's rows look
// otherwise some day, nothing is hidden.
import { awayOf, type RowSeen, type Run, runsOf } from "./quiet-rules.ts";

/** What stands for a run over its first row. */
export type Shown = {
	readonly key: string;
	readonly place: HTMLElement;
	readonly count: number;
	readonly time: string;
	readonly shown: boolean;
	readonly press: () => void;
};

const LINE = "[data-quiet-line]";
const AWAY = "data-studio-no-room";
const TUCKED = "data-studio-tucked";
const IN_RUN = "data-studio-in-run";
const PLACE = "data-studio-run";

/** One conversation's rows on the page, and the runs in them. */
type Watch = {
	readonly rows: HTMLElement;
	readonly name: string;
	readonly stop: () => void;
	readonly letters: MutationObserver;
	runs: readonly Shown[];
};
const watches = new Map<HTMLElement, Watch>();
/** The lines of the runs unfolded, by conversation and entry, as long as the page is open. */
const unfolded = new Set<string>();
/** The entries a jump has unfolded already: folded again they stay so. */
const jumped = new Set<string>();

let quiet = false;
/** Whether quiet lines take room at all, by Pi's Detail level. */
export function setQuiet(now: boolean): void {
	quiet = now;
	for (const watch of watches.values()) settle(watch);
}

let all: readonly Shown[] = [];
const listeners = new Set<() => void>();
export const runsShown = (): readonly Shown[] => all;
export function onRuns(tell: () => void): () => void {
	listeners.add(tell);
	return () => listeners.delete(tell);
}

/** The conversation `element` is in, for what is kept by its entries. */
export function threadOf(element: Element): string {
	const at = element.closest<HTMLElement>("[data-transcript]");
	const session = element.closest<HTMLElement>("[data-coding-session], [data-transcript-session]")?.dataset;
	return `${session?.codingSession ?? session?.transcriptSession ?? ""}/${at?.dataset.transcript ?? ""}`;
}

/** Looks after the rows of the conversation `line` is in, from now on. */
export function watchRows(line: Element): void {
	const rows = line.closest<HTMLElement>("[data-scroll-anchor]")?.parentElement;
	if (!rows) return;
	const known = watches.get(rows);
	if (known !== undefined) {
		settle(known);
		return;
	}
	for (const gone of watches.values()) {
		if (gone.rows.isConnected) continue;
		gone.stop();
		watches.delete(gone.rows);
	}
	const settled = () => settle(watch);
	// Its rows come and go. Two of them, as the second look at an element takes the place of the first.
	const comings = new MutationObserver(settled);
	comings.observe(rows, { childList: true });
	// One is jumped to, a line in one is unfolded, or is none any more as what it tells of failed.
	const marks = new MutationObserver(settled);
	marks.observe(rows, {
		attributes: true,
		subtree: true,
		attributeFilter: ["aria-expanded", "data-reveal-entry", "data-quiet-line", "data-transcript-answer"],
	});
	// An answer comes into the last row, and its letters after it: until there are some it may be a tick, and that may go on.
	const letters = new MutationObserver(settled);
	const stop = () => {
		comings.disconnect();
		marks.disconnect();
		letters.disconnect();
	};
	const watch: Watch = { rows, name: threadOf(rows), stop, letters, runs: [] };
	watches.set(rows, watch);
	settle(watch);
}

/** Studio is off again: nothing is looked after any more. */
export function leaveRows(): void {
	for (const { stop } of watches.values()) stop();
	watches.clear();
	all = [];
}

/** What `row` holds, but for its key. */
function seenIn(row: HTMLElement): Omit<RowSeen, "key"> {
	// Nothing is drawn in it, or it is the list's own edge.
	if (![...row.children].some((child) => !child.hasAttribute(PLACE))) return { empty: true };
	if (row.querySelector("[data-transcript-edge]") !== null) return { empty: true };
	return {
		line: row.querySelector(LINE) !== null,
		tick: isTick(row.querySelector("[data-transcript-answer]")),
		visited: row.dataset.revealEntry !== undefined,
		open: row.querySelector(`${LINE} [aria-expanded="true"]`) !== null,
	};
}

/** What `answer` says, without what stands around it. */
const saidIn = (answer: Element) => answer.querySelector("[data-transcript-markdown]")?.textContent?.trim() ?? "";

/** Whether `answer` is "✓" alone. */
const isTick = (answer: Element | null) => answer !== null && saidIn(answer) === "✓";

const press = (line: Element | null, expanded: "true" | "false") =>
	line?.querySelector<HTMLElement>(`[aria-expanded="${expanded}"]`)?.click();

function settle(watch: Watch): void {
	const { rows, name, runs: before } = watch;
	const elements = [...rows.children] as HTMLElement[];
	const idOf = (row: HTMLElement) => `${name}:${row.dataset.scrollAnchor}`;
	for (const row of elements) {
		const id = idOf(row);
		if (row.dataset.revealEntry === undefined) {
			jumped.delete(id);
			continue;
		}
		if (jumped.has(id)) continue;
		jumped.add(id);
		const line = row.querySelector(LINE);
		if (line === null) continue;
		if (row.hasAttribute(TUCKED)) unfolded.add(id);
		press(line, "false");
	}
	watch.letters.disconnect();
	const last = elements.findLast(
		(row) => row.childElementCount > 0 && row.querySelector("[data-transcript-edge]") === null,
	);
	const answer = last?.querySelector("[data-transcript-answer]") ?? null;
	if (last && (answer === null || ["", "✓"].includes(saidIn(answer))))
		watch.letters.observe(last, { childList: true, characterData: answer !== null, subtree: true });
	const seen = elements.map((row): RowSeen => ({ key: idOf(row), ...seenIn(row) }));
	const begins = rows.querySelector('[data-transcript-edge="start"]') !== null;
	const away = awayOf(seen, { quiet, begins });
	for (const [at, row] of elements.entries()) row.toggleAttribute(AWAY, away.has(at));
	const runs = quiet ? [] : runsOf(seen, unfolded);
	const inRun = new Map<HTMLElement, Run>();
	for (const run of runs) for (const row of elements.slice(run.from, run.to + 1)) inRun.set(row, run);
	for (const row of elements) {
		row.toggleAttribute(TUCKED, inRun.get(row)?.shown === false);
		row.toggleAttribute(IN_RUN, inRun.get(row)?.shown === true);
	}
	const next = runs.map((run): Shown => {
		const members = elements.slice(run.from, run.to + 1);
		const lines = members.filter((_, at) => seen[run.from + at]?.line);
		const first = members[0] as HTMLElement;
		const time = members
			.findLast((row) => row.querySelector("time")?.textContent)
			?.querySelector("time")?.textContent;
		// What a run says stands in its first row, over what React draws there and never touches.
		let place = first.querySelector<HTMLElement>(`:scope > [${PLACE}]`);
		if (place === null) {
			place = document.createElement("div");
			place.setAttribute(PLACE, "");
			first.prepend(place);
		}
		const ids = lines.map(idOf);
		// A new line unfolds with the run it comes to.
		if (run.shown) for (const id of ids) unfolded.add(id);
		return {
			key: idOf(first),
			place,
			count: run.count,
			time: time ?? "",
			shown: run.shown,
			press: () => {
				for (const id of ids) {
					if (run.shown) unfolded.delete(id);
					else unfolded.add(id);
				}
				if (run.shown) for (const line of lines) press(line.querySelector(LINE), "true");
				if (watches.get(rows) === watch) settle(watch);
			},
		};
	});
	const kept = new Set(next.map(({ place }) => place));
	const same =
		next.length === before.length &&
		next.every((run, at) => {
			const old = before[at];
			return old?.place === run.place && old.count === run.count && old.time === run.time && old.shown === run.shown;
		});
	// Its press closes over its lines: the new ones are said even where it looks the same.
	watch.runs = next;
	if (same && next.length === 0) return;
	all = [...watches.values()].flatMap(({ runs }) => runs);
	for (const tell of listeners) tell();
	for (const row of elements)
		for (const place of row.querySelectorAll(`:scope > [${PLACE}]`))
			if (!kept.has(place as HTMLElement)) place.remove();
}
