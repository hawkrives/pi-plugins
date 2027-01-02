// What a person selected in the pane, and where it is from.

import { linesIn } from "./excerpt.ts";

/** A part of what the pane shows. `at`: which one, in words; `link`: its own page. */
export type Pick = { readonly at: string; readonly link: string; readonly text: string };

/** Names lines of a file in the reader's language. */
type Lines = (path: string, lines: string) => string;

const SIGNS: Record<string, string> = { added: "+", removed: "-", same: " ", hunk: "" };
const numberOf = (value: string | undefined) => (value === undefined || value === "" ? undefined : Number(value));

/** The selection in `root`, if there is one. Lines of a diff count whole, with their signs. */
export function pickIn(root: HTMLElement | null, linesOf: Lines): Pick | undefined {
	const selection = root?.ownerDocument.getSelection();
	if (root === null || !selection || selection.isCollapsed || selection.rangeCount === 0) return undefined;
	const range = selection.getRangeAt(0);
	const start = range.startContainer;
	if (!root.contains(start)) return undefined;
	const from = (start instanceof HTMLElement ? start : start.parentElement)?.closest<HTMLElement>("[data-pulls-at]");
	if (!from) return undefined;
	const { pullsAt: at = "", pullsUrl: link = "" } = from.dataset;
	const rows = [...from.querySelectorAll<HTMLElement>("[data-pulls-row]")].filter((row) => range.intersectsNode(row));
	if (rows.length === 0) {
		const text = selection.toString().trim();
		return text === "" ? undefined : { at, link, text };
	}
	const text = rows.map((row) => `${SIGNS[row.dataset.pullsRow!]}${row.dataset.pullsText}`).join("\n");
	const lines = linesIn(rows.map((row) => ({ old: numberOf(row.dataset.old), new: numberOf(row.dataset.new) })));
	return { at: linesOf(at, lines), link, text };
}
