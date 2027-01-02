// The lines on the page: each run of the agent's work that is over and in sight gets the words its session's worker has
// for it. Pi lets no plugin draw a run's line, so they are put on its row for `doings.module.css`, by marks Pi doesn't
// promise; where one changes, the row shows Pi's own words.
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useState } from "react";
import { DetailLevel } from "../shared/detail.ts";
import { Doings, RUNS_MAX, type RunAsked } from "./contract.ts";
import "./doings.module.css";

const TRANSCRIPT = "[data-transcript]";
const SESSION = "[data-transcript-session], [data-coding-session]";
const RUN = '[data-scroll-anchor^="run:"]';
const DOING = "data-titles-doing";
/** How often the page is looked at, at most, while things on it change. */
const LOOK = 600;
const NO_READ = [] as const;

type Chat = { readonly session: SessionId; readonly conversation: ConversationKey };

/** The session `transcript` is of. */
function sessionOf(transcript: HTMLElement): SessionId | undefined {
	const at = transcript.closest<HTMLElement>(SESSION)?.dataset;
	return (at?.transcriptSession || at?.codingSession || undefined) as SessionId | undefined;
}

/** The conversations on the page. */
function chatsShown(): Chat[] {
	const chats = new Map<string, Chat>();
	for (const element of document.querySelectorAll<HTMLElement>(TRANSCRIPT)) {
		const session = sessionOf(element);
		const conversation = element.dataset.transcript as ConversationKey | undefined;
		if (session && conversation) chats.set(`${session}/${conversation}`, { session, conversation });
	}
	return [...chats.values()];
}

/**
 * The run rows of `session`'s `conversation`. Only its own: conversation keys repeat from session to session (each one's
 * first is "1"), and two chats on the page (a panel over a session) taking each other's rows took each other's lines
 * off again and again, the line fading in anew each time.
 */
function rowsOf(session: SessionId, conversation: ConversationKey): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>(`[data-transcript="${CSS.escape(conversation)}"]`)]
		.filter((transcript) => sessionOf(transcript) === session)
		.flatMap((transcript) => [...transcript.querySelectorAll<HTMLElement>(RUN)]);
}

/** Calls `look` soon after the page changes or scrolls, also while it goes on changing. */
function onChanges(look: () => void): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const soon = () => {
		timer ??= setTimeout(() => {
			timer = undefined;
			if (!document.hidden) look();
		}, LOOK);
	};
	const changes = new MutationObserver(soon);
	changes.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-scroll-anchor"] });
	const passive = { capture: true, passive: true };
	document.addEventListener("scroll", soon, passive);
	document.addEventListener("visibilitychange", soon);
	soon();
	return () => {
		clearTimeout(timer);
		changes.disconnect();
		document.removeEventListener("scroll", soon, passive);
		document.removeEventListener("visibilitychange", soon);
	};
}

export function RunDoings() {
	const [chats, setChats] = useState<readonly Chat[]>([]);
	useEffect(
		() =>
			onChanges(() => {
				const now = chatsShown();
				setChats((before) => (JSON.stringify(before) === JSON.stringify(now) ? before : now));
			}),
		[],
	);
	return chats.map((chat) => <InChat key={`${chat.session}/${chat.conversation}`} {...chat} />);
}

function InChat({ session, conversation }: Chat) {
	const hold = useHeld(Doings, { session, conversation }, NO_READ);
	const ask = hold.kind === "ready" ? hold.held.can.send?.lines : undefined;
	// At "Answers only" a run is its turn's work, notes and all.
	const [level] = usePreference(DetailLevel);
	const whole = level === 1;
	/** The lines there are, by their run (`keyOf`); `""`: none to be had. */
	const [lines] = useState(() => new Map<string, string>());
	useEffect(() => {
		if (ask === undefined) return;
		let ended = false;
		let asking = false;
		const look = async () => {
			const rows = rowsOf(session, conversation);
			const runOf = (row: HTMLElement): RunAsked => {
				const run = { last: lastOf(row), before: entryAfter(row) };
				if (!whole) return run;
				const after = runBefore(row);
				return after === undefined ? { ...run, whole } : { ...run, whole, after };
			};
			for (const row of rows) say(row, isOver(row) ? lines.get(keyOf(runOf(row))) : undefined);
			if (asking) return;
			const wanted = rows
				.filter((row) => isOver(row) && !lines.has(keyOf(runOf(row))) && isNear(row))
				.slice(-RUNS_MAX);
			if (wanted.length === 0) return;
			const runs = wanted.map(runOf);
			asking = true;
			const given = await ask({ runs }, BACKGROUND_CONTEXT).catch(() => undefined);
			asking = false;
			// The link was lost: asked again when something next changes.
			if (ended || given === undefined) return;
			for (const [at, run] of runs.entries()) {
				const line = given[at];
				if (typeof line === "string") lines.set(keyOf(run), line);
			}
			void look();
		};
		const stop = onChanges(() => void look());
		return () => {
			ended = true;
			stop();
		};
	}, [ask, session, conversation, lines, whole]);
	return null;
}

const lastOf = (row: HTMLElement) => row.dataset.scrollAnchor?.slice("run:".length) ?? "";
const isOver = (row: HTMLElement) => row.querySelector("[data-transcript-working]") === null;

/** Whether `row` is in the window, or less than one more away. */
function isNear(row: HTMLElement): boolean {
	const { top, bottom, height } = row.getBoundingClientRect();
	return height > 0 && bottom > -innerHeight && top < innerHeight * 2;
}

/** What a run is known by on this page. */
const keyOf = ({ last, whole, after }: RunAsked) => (whole ? `turn:${after ?? ""}:${last}` : last);

/** The last step of the run before `row` in its turn, which a card of its own stands between; none at the turn's start. */
function runBefore(row: HTMLElement): string | undefined {
	for (let back = row.previousElementSibling; back !== null; back = back.previousElementSibling) {
		const anchor = (back as HTMLElement).dataset.scrollAnchor ?? "";
		if (anchor.startsWith("entry:")) return undefined;
		if (anchor.startsWith("run:")) return anchor.slice("run:".length);
	}
	return undefined;
}

/** The first message after `row`, which the run lies before. */
function entryAfter(row: HTMLElement): number | null {
	for (let next = row.nextElementSibling; next !== null; next = next.nextElementSibling) {
		const entry = /^entry:(\d+)$/.exec((next as HTMLElement).dataset.scrollAnchor ?? "")?.[1];
		if (entry !== undefined) return Number(entry);
	}
	return null;
}

/** Puts `line` on `row`, or gives it back Pi's own words. */
function say(row: HTMLElement, line: string | undefined): void {
	if (!line) {
		row.removeAttribute(DOING);
		return;
	}
	// Its last words: before them stands a comma for screen readers.
	const failed = row.querySelector('[data-transcript-activity] [data-current] [data-semantic="negative"]')?.lastChild
		?.textContent;
	row.style.setProperty("--titles-doing", quoted(line));
	if (failed) row.style.setProperty("--titles-failed", quoted(` · ${failed}`));
	else row.style.removeProperty("--titles-failed");
	row.setAttribute(DOING, "");
}

/** `text` as a CSS string. */
const quoted = (text: string) => `"${text.replace(/["\\]/g, "\\$&").replace(/\s+/g, " ")}"`;
