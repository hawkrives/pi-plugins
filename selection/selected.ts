// The text selected in a conversation on the page, read from the page: what it says, the message it is in, and where it
// stands.
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type MentionParts, pastedMentionParts } from "@earendil-works/pi-roam/v1/web/mentions";
import { type Chip, type Words, wordsOf } from "./words.ts";

export type Selected = Words & {
	/** As the browser gives it, a file's chip as its full path. */
	readonly text: string;
	/** That with its chips, where it has any. */
	readonly textParts?: MentionParts;
	readonly conversation: ConversationKey;
	readonly session: SessionId | undefined;
	/** The message it starts in, once kept. */
	readonly entry: number | undefined;
	readonly range: Range;
	readonly transcript: HTMLElement;
};

/** What is selected in a conversation now; `undefined` for nothing, or something elsewhere. */
export function selectedNow(): Selected | undefined {
	const selection = getSelection();
	if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
	const range = selection.getRangeAt(0).cloneRange();
	const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
	const transcript = start?.closest<HTMLElement>("[data-transcript]");
	if (!start || !transcript) return undefined;
	// Three clicks on the last paragraph end the selection in whatever comes after the conversation.
	if (!transcript.contains(range.endContainer)) range.setEnd(transcript, transcript.childNodes.length);
	const { text, parts } = copyOf(selection, transcript);
	if (text.trim() === "") return undefined;
	const words = wordsOf(range, chipsIn(text, parts));
	if (words.markdown === "") return undefined;
	const anchor = start.closest<HTMLElement>("[data-scroll-anchor]")?.dataset.scrollAnchor;
	const entry = /^entry:([1-9]\d*)$/.exec(anchor ?? "")?.[1];
	const session = transcript.closest<HTMLElement>("[data-coding-session], [data-transcript-session]")?.dataset;
	const id = session?.codingSession || session?.transcriptSession;
	return {
		...words,
		text,
		...(parts !== undefined && { textParts: parts }),
		conversation: transcript.dataset.transcript as ConversationKey,
		session: id ? sessionOf(id as WorkspaceId) : undefined,
		entry: entry === undefined ? undefined : Number(entry),
		range,
		transcript,
	};
}

/** The selection's plain text and chips. The transcript's own copy knows them: it is asked as a copy would ask it. */
function copyOf(
	selection: Selection,
	transcript: HTMLElement,
): { readonly text: string; readonly parts: MentionParts | undefined } {
	const clipboardData = new DataTransfer();
	const asked = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData });
	transcript.dispatchEvent(asked);
	const text = asked.defaultPrevented ? clipboardData.getData("text/plain") : "";
	return text === ""
		? { text: selection.toString(), parts: undefined }
		: { text, parts: pastedMentionParts(clipboardData) };
}

/** The chips among `parts`, each with what `text`, the same in words, says in its place. */
function chipsIn(text: string, parts: MentionParts = []): Chip[] {
	const pattern = parts.map((part) =>
		typeof part === "string" ? part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&") : "([\\s\\S]*?)",
	);
	const said = new RegExp(`^${pattern.join("")}$`).exec(text)?.slice(1);
	return parts
		.filter((part) => typeof part !== "string")
		.map((mention, at) => ({ mention, said: said?.[at] ?? mention.label }));
}

/** A box in the window. */
type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
export type Spot = { readonly x: number; readonly y: number };

const GAP = 8;
/** A phone's own handles hang below the selection, its own menu stands over it. */
const HANDLES = 28;
const PHONES_MENU = 60;
const EDGE = 8;

/**
 * Where a menu of `size` stands: over the first line, else under the last. By touch the other way round, as the phone's
 * own menu comes over it. `undefined` while the selection is scrolled out of `within`.
 */
export function spotFor(
	lines: readonly Box[],
	within: Box,
	size: { readonly width: number; readonly height: number },
	touch: boolean,
): Spot | undefined {
	const shown = lines.filter((line) => line.bottom > within.top && line.top < within.bottom);
	const [first, last] = [shown[0], shown.at(-1)];
	if (first === undefined || last === undefined) return undefined;
	const lowest = within.bottom - EDGE - size.height;
	const above = first.top - (touch ? PHONES_MENU : GAP) - size.height;
	const below = last.bottom + (touch ? HANDLES : GAP);
	const fits = (y: number) => y >= within.top + EDGE && y <= lowest;
	// A long one has neither: then on its words, but not on its end, where a finger takes the handle.
	const amid = touch ? Math.min(lowest, last.top - GAP - size.height) : within.top + EDGE;
	const y = (touch ? [below, above] : [above, below]).find(fits) ?? Math.max(within.top + EDGE, amid);
	const line = y === above ? first : last;
	const x = Math.max(within.left + EDGE, Math.min(line.left, within.right - EDGE - size.width));
	return { x, y };
}

/** The lines of what is selected, top to bottom, each from where it begins: bold words, or a word just written, have boxes of their own. */
export function linesOf(range: Range): Box[] {
	const boxes = [...range.getClientRects()].filter((box) => box.width >= 1 && box.height >= 1);
	const lines: Box[] = [];
	for (const { left, top, right, bottom } of boxes.sort((a, b) => a.top - b.top)) {
		const line = lines.at(-1);
		if (line === undefined || (top + bottom) / 2 > line.bottom) lines.push({ left, top, right, bottom });
		else
			lines[lines.length - 1] = {
				left: Math.min(left, line.left),
				top: line.top,
				right: Math.max(right, line.right),
				bottom: Math.max(bottom, line.bottom),
			};
	}
	return lines;
}

/** The part of the window `transcript` shows in: down to the message box over it. */
export function windowOf(transcript: HTMLElement): Box {
	const { left, right, top, bottom } = transcript.getBoundingClientRect();
	const foot = transcript.closest("[data-attach-drop]")?.querySelector("[data-main-foot]");
	const end = foot?.getBoundingClientRect().top ?? bottom;
	return {
		left: Math.max(left, 0),
		top: Math.max(top, 0),
		right: Math.min(right, innerWidth),
		bottom: Math.min(bottom, end, innerHeight),
	};
}
