// The row a person reads stays where it is as Pi draws older ones over it, in Safari. Pi, or the browser, moves the list by
// as much as came over it. An iPhone undoes that where a finger is down or a flick goes on, or was as the page was busy
// drawing: the chat is thrown up by all that came. And Safari's own keeping (27) can be off for a whole visit.
// So nothing is moved while it may be undone: what came stands over the list's start, out of reach, by a margin, and the
// list's position means what it meant. At rest the margin goes and the list is moved. Other browsers keep the row themselves.
import { useEffect } from "react";

const LIST = "[data-transcript-scroller]";
/** Nobody touched or moved the list for this many milliseconds: it rests. */
const RESTS_MS = 120;
/** A move of ours may be undone within this. */
const UNDONE_MS = 1_000;
/** Between two looks a reader goes no further than this. */
const SMALL = 100;
/** As near as this to its end a list is at it, and Pi has it follow: its own measure (`list/plain-list.tsx`). */
const AT_END = 4;
/** One of the rows may go as others come: the next one is held then. */
const ROWS = 4;

type Row = { readonly element: HTMLElement; readonly anchor: string | undefined; readonly top: number };

/** Where a finger is down. A row that went from the page takes its finger's end along. */
let finger: Node | undefined;

/** Safari, by a font only it has: as Pi tells it. */
const isSafari = () => CSS.supports("font", "-apple-system-body");

class Kept {
	readonly #list: HTMLElement;
	readonly #box: HTMLElement;
	readonly #resized: ResizeObserver;
	#rows: readonly Row[] = [];
	#high = 0;
	#at = 0;
	#reversed = false;
	#moved = 0;
	/** How much of the rows is out of reach over the list's start. */
	#out = 0;
	#brought: { readonly by: number; readonly at: number } | undefined;
	#tookBack: number | undefined;
	#rest: ReturnType<typeof setTimeout> | undefined;
	#frame = 0;

	constructor(list: HTMLElement, box: HTMLElement) {
		this.#list = list;
		this.#box = box;
		// After the list is laid out and before it is painted; Pi's own look at it, which is older, comes first.
		this.#resized = new ResizeObserver(() => this.#hold());
		this.#resized.observe(box, { box: "border-box" });
		this.moves();
	}

	/** Somebody moves the list, or something in it is pressed. */
	moves(): void {
		this.#moved = performance.now();
		// Rows came or went in the same frame: their own look follows.
		if (this.#high === 0 || this.#high === this.#box.offsetHeight) this.#read();
	}

	/** Whether Pi shall not hear of it: we took back a move of its own, and near the start it would draw the next rows at once. */
	scrolled(): boolean {
		const quiet = this.#tookBack !== undefined && Math.abs(this.#list.scrollTop - this.#tookBack) <= 1;
		this.#tookBack = undefined;
		const brought = this.#brought;
		if (brought !== undefined && performance.now() - brought.at < UNDONE_MS) {
			const by = this.#list.scrollTop - this.#at;
			if (brought.by > SMALL && Math.abs(by + brought.by) < SMALL) {
				this.#brought = undefined;
				this.#putOut(brought.by);
			}
		}
		// Neither our own nor Pi's, for rows that came in the same frame, is a move of the reader's.
		if (quiet) this.#read();
		else if (this.#high === this.#box.offsetHeight) this.moves();
		return quiet;
	}

	stop(): void {
		clearTimeout(this.#rest);
		cancelAnimationFrame(this.#frame);
		this.#resized.disconnect();
		this.#box.style.removeProperty("margin-block-start");
	}

	/** Pi puts a list back too, at Back and at a reload. */
	#isPutBack(): boolean {
		const { restoring, scrollWanted } = this.#list.dataset;
		return restoring !== undefined || scrollWanted !== undefined;
	}

	#read(): void {
		const list = this.#list;
		this.#high = this.#box.offsetHeight;
		this.#at = list.scrollTop;
		this.#reversed = list.dataset.reversed !== undefined;
		this.#rows = this.#isAtEnd() ? [] : this.#seen();
	}

	#isAtEnd(): boolean {
		const list = this.#list;
		// Before Safari 27 Pi has a list count from its end, below 0, while the agent rests.
		const end = list.dataset.reversed === undefined ? list.scrollHeight - list.clientHeight : 0;
		return end - list.scrollTop <= AT_END;
	}

	/** The first rows in sight that have any height. */
	#seen(): readonly Row[] {
		const from = this.#list.getBoundingClientRect().top;
		const rows = this.#box.children;
		let [low, high] = [0, rows.length];
		while (low < high) {
			const middle = (low + high) >> 1;
			if ((rows[middle]?.getBoundingClientRect().bottom ?? 0) <= from) low = middle + 1;
			else high = middle;
		}
		const seen: Row[] = [];
		for (let at = low; at < rows.length && seen.length < ROWS; at++) {
			const element = rows[at] as HTMLElement;
			const { top, height } = element.getBoundingClientRect();
			if (height > 0 && element.dataset.rowKey !== "edge")
				seen.push({ element, anchor: element.dataset.scrollAnchor, top: top - from });
		}
		return seen;
	}

	/** How far the row read is from where it was; `undefined` with none. */
	#off(): number | undefined {
		// A row drawn for another entry than before is another.
		const row = this.#rows.find((one) => one.element.isConnected && one.element.dataset.scrollAnchor === one.anchor);
		return row && row.element.getBoundingClientRect().top - this.#list.getBoundingClientRect().top - row.top;
	}

	/** The rows are higher or lower than they were: what came over the one read goes out of reach. */
	#hold(): void {
		const list = this.#list;
		const off = this.#off();
		const reversed = list.dataset.reversed !== undefined;
		// A list that counts from its end needs none of it.
		if (off !== undefined && !reversed && !this.#reversed && !this.#isPutBack()) {
			const went = list.scrollTop - this.#at;
			const came = off + went;
			if (Math.abs(came) > 1) {
				// Moved for it already, by Pi or the browser, and maybe not by all of it, as a drawing found its height only
				// after: taken back before anybody sees it, but for the little a reader went on meanwhile.
				const further = Math.abs(went - came) < Math.abs(went) ? went - came : went;
				const reads = performance.now() - this.#moved < RESTS_MS && Math.abs(further) < SMALL;
				const to = this.#at + (reads ? further : 0);
				this.#putOut(this.#out + came);
				if (Math.abs(list.scrollTop - to) > 1) {
					list.scrollTop = to;
					this.#tookBack = list.scrollTop;
				}
			}
		}
		this.#read();
	}

	#putOut(out: number): void {
		this.#out = out;
		this.#box.style.marginBlockStart = `${-out}px`;
		if (this.#rest === undefined) this.#wait(RESTS_MS);
	}

	/** A busy page has its frames late, and a glide's next step with them: a frame without one has to come too. */
	#wait(ms: number): void {
		this.#rest = setTimeout(() => {
			this.#frame = requestAnimationFrame(() => this.#bringIn());
		}, ms);
	}

	/** What is out of reach comes within it, once the list rests. */
	#bringIn(): void {
		const rested = performance.now() - this.#moved;
		// Rows came or went that are not looked at yet: where the row read was is known only before.
		const isNew = this.#high !== this.#box.offsetHeight;
		if (rested < RESTS_MS || isNew || finger?.isConnected || this.#isPutBack()) {
			this.#wait(Math.max(RESTS_MS - rested, RESTS_MS / 2));
			return;
		}
		this.#rest = undefined;
		const [list, by] = [this.#list, this.#out];
		this.#read();
		const atEnd = this.#rows.length === 0;
		const to = list.scrollTop + by;
		this.#out = 0;
		this.#box.style.removeProperty("margin-block-start");
		if (list.dataset.reversed === undefined) {
			list.scrollTop = atEnd ? list.scrollHeight : to;
			const off = this.#off();
			if (off !== undefined && Math.abs(off) > 1) list.scrollTop += off;
			// It didn't take: later, then.
			if (!atEnd && by > SMALL && Math.abs(list.scrollTop - to + by) < SMALL) {
				this.#putOut(by);
				return;
			}
			this.#brought = { by, at: performance.now() };
		}
		this.#tookBack = undefined;
		this.#read();
		// Pi hears of it at once: it holds its row by where that was before, till then.
		list.dispatchEvent(new Event("scroll"));
	}
}

export function KeptRow() {
	useEffect(() => {
		if (!isSafari()) return;
		const all = new Map<HTMLElement, Kept>();
		const listening = new AbortController();
		const how = { signal: listening.signal, capture: true, passive: true };
		const listOf = ({ target }: Event) => (target instanceof Element ? target.closest<HTMLElement>(LIST) : null);
		document.addEventListener(
			"scroll",
			(event) => {
				const list = event.target;
				if (!(list instanceof HTMLElement) || !list.matches(LIST)) return;
				const kept = all.get(list);
				if (kept !== undefined) {
					if (kept.scrolled()) event.stopImmediatePropagation();
					return;
				}
				for (const [gone, kept] of all) {
					if (gone.isConnected) continue;
					kept.stop();
					all.delete(gone);
				}
				if (list.firstElementChild instanceof HTMLElement) all.set(list, new Kept(list, list.firstElementChild));
			},
			how,
		);
		for (const type of ["touchstart", "touchend", "touchcancel"])
			document.addEventListener(
				type,
				(event) => {
					const { touches } = event as TouchEvent;
					finger = touches.length > 0 && event.target instanceof Node ? event.target : undefined;
				},
				how,
			);
		for (const type of ["wheel", "touchstart", "touchmove", "touchend", "click", "keydown"])
			document.addEventListener(
				type,
				(event) => {
					const list = listOf(event);
					for (const [one, kept] of all) if (list === null || one === list) kept.moves();
				},
				how,
			);
		return () => {
			listening.abort();
			for (const kept of all.values()) kept.stop();
		};
	}, []);
	return null;
}
