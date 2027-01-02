// A plan as lines: the parts a person comments on, what a revision changed, where a note's lines went, and which lines
// a selection is on. Lines count from 1; a plan's text has `\n` alone.

import type { MarkdownBlock } from "@earendil-works/elanor-markdown/core";

/** A part of a plan that is drawn and commented on as one: a block, or one item of a list with what is under it. */
export type Piece = { readonly block: MarkdownBlock; readonly first: number; readonly last: number };

/** The lines from `start` to `end` of `text`. */
export const linesOf = (text: string, { start, end }: { readonly start: number; readonly end: number }) =>
	text
		.split("\n")
		.slice(start - 1, end)
		.join("\n");

const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/;

/** Where the items of a list start in its source, as offsets; nothing for any other block. */
function itemStarts(source: string): number[] {
	const starts: number[] = [];
	/** How far in an item's own lines are: a mark further in is in the item. */
	let inside = 0;
	let at = 0;
	for (const line of source.split("\n")) {
		const mark = ITEM.exec(line);
		if (at === 0 && mark === null) return [];
		if (mark !== null && (at === 0 || mark[1]!.length < inside)) {
			starts.push(at);
			inside = mark[1]!.length + mark[2]!.length + 1;
		}
		at += line.length + 1;
	}
	return starts;
}

/** The parts of `text`, from its Markdown blocks. */
export function piecesOf(text: string, blocks: readonly MarkdownBlock[]): Piece[] {
	const pieces: Piece[] = [];
	let line = 1;
	let read = 0;
	const lineAt = (offset: number) => {
		for (; read < offset; read++) if (text[read] === "\n") line++;
		return line;
	};
	const add = (block: MarkdownBlock) => {
		if (block.source.trim() === "") return;
		const blank = /^(?:[ \t]*\n)*/.exec(block.source)![0].length;
		const first = lineAt(block.start + blank);
		const lines = block.source.slice(blank).trimEnd().split("\n").length;
		pieces.push({ block, first, last: first + lines - 1 });
	};
	for (const block of blocks) {
		const starts = itemStarts(block.source);
		if (starts.length < 2) add(block);
		else {
			for (const [at, from] of starts.entries()) {
				const { start, taskOffset, definitions } = block;
				// Without the parts the whole list was read in: they are of its whole source.
				const source = block.source.slice(from, starts[at + 1]);
				add({ source, start: start + from, taskOffset, definitions });
			}
		}
	}
	return pieces;
}

/** A line of the older or newer text. `old` and `now`: its number there, or that of the line it would stand before. */
export type Op = {
	readonly kind: "same" | "added" | "removed";
	readonly text: string;
	readonly old: number;
	readonly now: number;
};

/** The most pairs of lines compared: past it, the lines between the first and the last change count as rewritten. */
const PAIRS_MAX = 4_000_000;

/** A line as it is compared: an item's number is none of it, since a step put in gives every later one another. */
const unnumbered = (line: string) => line.replace(/^(\s*)\d{1,9}([.)]\s)/, "$1#$2");

/** What turns `before` into `after`, line by line; within a change, what was removed comes first. */
export function diff(before: string, after: string): Op[] {
	const old = before.split("\n");
	const now = after.split("\n");
	const [oldKeys, nowKeys] = [old.map(unnumbered), now.map(unnumbered)];
	let head = 0;
	while (head < old.length && head < now.length && oldKeys[head] === nowKeys[head]) head++;
	let tail = 0;
	while (tail < old.length - head && tail < now.length - head && oldKeys.at(-1 - tail) === nowKeys.at(-1 - tail))
		tail++;
	const rows = old.length - head - tail;
	const columns = now.length - head - tail;
	// `common[i * width + j]`: how many lines the rests from `i` and `j` on have in common.
	const width = columns + 1;
	const compared = rows * columns <= PAIRS_MAX;
	const common = new Uint32Array(compared ? (rows + 1) * width : 0);
	if (compared) {
		for (let i = rows - 1; i >= 0; i--) {
			for (let j = columns - 1; j >= 0; j--) {
				common[i * width + j] =
					oldKeys[head + i] === nowKeys[head + j]
						? common[(i + 1) * width + j + 1]! + 1
						: Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
			}
		}
	}
	const ops: Op[] = [];
	let i = 0;
	let j = 0;
	const put = (kind: Op["kind"]) => {
		ops.push({ kind, text: kind === "added" ? now[j]! : old[i]!, old: i + 1, now: j + 1 });
		if (kind !== "added") i++;
		if (kind !== "removed") j++;
	};
	while (i < old.length || j < now.length) {
		const [row, column] = [i - head, j - head];
		if (row < 0 || (row >= rows && column >= columns)) put("same");
		else if (column >= columns) put("removed");
		else if (row >= rows) put("added");
		else if (!compared) put("removed");
		else if (oldKeys[i] === nowKeys[j]) put("same");
		else put(common[(row + 1) * width + column]! >= common[row * width + column + 1]! ? "removed" : "added");
	}
	return inOrder(ops);
}

/** `ops` with what each change removed before what it added. */
function inOrder(ops: readonly Op[]): Op[] {
	return changesOf(ops).flatMap(({ same, removed, added }) => {
		const [old, now] = [(removed[0] ?? added[0])?.old ?? 0, (removed[0] ?? added[0])?.now ?? 0];
		return [
			...same,
			...removed.map((op) => ({ ...op, now })),
			...added.map((op) => ({ ...op, old: old + removed.length })),
		];
	});
}

type Change = { readonly same: Op[]; readonly removed: Op[]; readonly added: Op[] };

/** The changes in `ops`, each with the unchanged lines before it. */
function changesOf(ops: readonly Op[]): Change[] {
	const changes: Change[] = [];
	let last: Change = { same: [], removed: [], added: [] };
	for (const op of ops) {
		if (op.kind === "same" && last.removed.length + last.added.length > 0) {
			changes.push(last);
			last = { same: [], removed: [], added: [] };
		}
		last[op.kind].push(op);
	}
	return [...changes, last];
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu));

/** How alike two lines are, from 0 to 1: the words they share among all of theirs. */
function likeness(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
	let shared = 0;
	for (const word of a) if (b.has(word)) shared++;
	return shared / Math.max(1, a.size + b.size - shared);
}
/** A line at least this like a removed one is that line, changed. */
const ALIKE = 0.4;

/** What changed in a part: `fresh`, all of it is new; else the lines taken out and put in. */
export type Changed = { readonly fresh: boolean; readonly lines: readonly Op[] };

/**
 * What `ops` changed in `pieces` of the newer text: by a part's index, and the lines that are gone by the index of the
 * part they stood before.
 */
export function changesIn(
	pieces: readonly Piece[],
	ops: readonly Op[],
): { readonly changed: ReadonlyMap<number, Changed>; readonly gone: ReadonlyMap<number, readonly string[]> } {
	const holding = (line: number) => pieces.findIndex(({ first, last }) => first <= line && line <= last);
	const lines = new Map<number, Op[]>();
	const gone = new Map<number, string[]>();
	const put = <T>(to: Map<number, T[]>, at: number, value: T) => to.set(at, [...(to.get(at) ?? []), value]);
	for (const change of changesOf(ops)) {
		const added = change.added.filter(({ text }) => text.trim() !== "");
		const removed = change.removed.filter(({ text }) => text.trim() !== "");
		const start = (change.removed[0] ?? change.added[0])?.now ?? 0;
		const around = holding(start - 1);
		const inOne = around >= 0 && around === holding(start + change.added.length) ? around : undefined;
		const candidates = removed.length === 0 ? [] : added.map((op) => ({ op, words: wordsOf(op.text) }));
		for (const op of removed) {
			const words = wordsOf(op.text);
			let best: { readonly now: number; readonly like: number } | undefined;
			for (const each of inOne === undefined ? candidates : []) {
				const like = likeness(words, each.words);
				if (like >= ALIKE && like > (best?.like ?? 0)) best = { now: each.op.now, like };
			}
			if (inOne !== undefined) put(lines, inOne, op);
			else if (best !== undefined) put(lines, holding(best.now), { ...op, now: best.now });
			else {
				const next = pieces.findIndex(({ last }) => last >= (added[0]?.now ?? start));
				put(gone, next < 0 ? pieces.length : next, op.text);
			}
		}
		for (const op of added) put(lines, holding(op.now), op);
	}
	// Lines that are in no part show nothing, such as a link's definition.
	lines.delete(-1);
	const kept = new Set(ops.flatMap(({ kind, text, now }) => (kind === "same" && text.trim() !== "" ? [now] : [])));
	const changed = [...lines]
		.sort(([a], [b]) => a - b)
		.map(([at, found]) => {
			const { first, last } = pieces[at]!;
			let fresh = found.every(({ kind }) => kind === "added");
			for (let line = first; line <= last; line++) if (kept.has(line)) fresh = false;
			const order = (op: Op) => op.now * 2 + (op.kind === "added" ? 1 : 0);
			return [at, { fresh, lines: found.sort((a, b) => order(a) - order(b)) }] as const;
		});
	return { changed: new Map(changed), gone };
}

/** Where lines `start` to `end` of the older text are in the newer one; nothing once one of them changed. */
export function moved(ops: readonly Op[], start: number, end: number): { start: number; end: number } | undefined {
	const lines = ops.filter(({ kind, old }) => kind === "same" && start <= old && old <= end);
	const first = lines[0]?.now;
	if (first === undefined || lines.length !== end - start + 1) return undefined;
	return lines.every(({ now }, at) => now === first + at) ? { start: first, end: first + end - start } : undefined;
}

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "");
/** A line of Markdown without what its reader doesn't see: an item's mark, a check box, where a link goes. */
const seen = (line: string) =>
	line.replace(/^[\s>]*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s)?/, "").replace(/\]\([^)]*\)/g, "]");

/**
 * The lines of `source` that `words`, selected where it is drawn, are on, from 0; `before`: what is drawn before them.
 * Only letters and digits are compared. Nothing where they aren't found.
 */
export function linesSelected(
	source: readonly string[],
	words: string,
	before: string,
): { readonly from: number; readonly to: number } | undefined {
	const wanted = letters(words);
	if (wanted === "") return undefined;
	const earlier = letters(before);
	let skip = 0;
	for (let at = earlier.indexOf(wanted); at >= 0; at = earlier.indexOf(wanted, at + 1)) skip++;
	const ends: number[] = [];
	let text = "";
	for (const line of source) {
		text += letters(seen(line));
		ends.push(text.length);
	}
	let at = text.indexOf(wanted);
	for (; skip > 0 && at >= 0; skip--) at = text.indexOf(wanted, at + 1);
	if (at < 0) return undefined;
	const lineOf = (index: number) => ends.findIndex((end) => index < end);
	return { from: lineOf(at), to: lineOf(at + wanted.length - 1) };
}
