// The foot of a chat on a phone. At rest Pi's own message box is a small pill at the end of one row that lies over the
// chat: a keyboard, a plugin's microphone, Stop while the agent works. The keyboard opens the whole of it, which goes again
// once a person leaves it; with something written it stays as it is. Nothing is a second box or draft: it is Pi's
// that is shown so, by one mark on the conversation (`data-studio-chat`), and all else is style (`chat-foot.module.css`).
// The line under it (model, place, figures) is seen when the person wants it (`line-switch.tsx`), or while something it
// opened stands on it, as Choose model does. On a desktop the box is Pi's own, and that line always there in Coding; in a chat
// another app shows it is as on a phone. A small pane (`data-studio-small-chat`) has the phone's row on a desktop too: there the
// cursor may be in the box while it is at rest, and the first letter opens it.
import { Composer, IconButton } from "@earendil-works/elanor-react";
import { createPortal, KeyboardIcon, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { AttacherProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useUnread } from "./awake.ts";
import styles from "./chat-foot.module.css";
import { LineShown } from "./line-shown.ts";
import { messages } from "./messages.ts";

/** Under a thumb: a narrow window with a mouse has room for a keyboard of its own, and stays Pi's. */
const PHONE = "(width < 48rem) and (pointer: coarse)";
/** As high as the row at rest mostly is. */
const ROW = 62;
/** What the button to the chat's end takes beside the box: itself and the gap. */
const END_ROOM = 54;
/** A finger that goes further than this scrolls. */
const SCROLLS = 10;
/** What closes on the line is gone from the page within this, so the line stays under it. */
const CLOSES_MS = 200;

const watchPhone = (changed: () => void) => {
	const query = matchMedia(PHONE);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
};
const isPhone = () => matchMedia(PHONE).matches;

/** In every message box, as a part that attaches nothing: Pi gives a plugin no other place inside one that takes no room. */
export function ChatFoot({ report }: AttacherProps) {
	const { t } = useMessages(messages);
	const phone = useSyncExternalStore(watchPhone, isPhone);
	const [foot, setFoot] = useState<HTMLElement>();
	const marked = useSmallMark(foot);
	const small = phone || marked;
	const find = useCallback(
		(mark: HTMLElement | null) => setFoot(mark?.closest<HTMLElement>("[data-main-foot]") ?? undefined),
		[],
	);
	useEffect(() => report({ kind: "none", why: t("attachesNothing") }), [report, t]);
	return (
		<>
			<span hidden ref={find} />
			{foot === undefined ? null : small ? (
				<Foot foot={foot} phone={phone} />
			) : foot.closest("[data-coding-app]") === null ? (
				<Line foot={foot} />
			) : null}
		</>
	);
}

/** Whether `foot` is in a small pane, also once the pane is marked or unmarked later (an assistant's popup expanded). */
function useSmallMark(foot: HTMLElement | undefined): boolean {
	const [small, setSmall] = useState(false);
	useLayoutEffect(() => {
		if (foot === undefined) return;
		const check = () => setSmall(foot.closest("[data-studio-small-chat]") !== null);
		check();
		const watch = new MutationObserver(check);
		watch.observe(document.body, { attributes: true, attributeFilter: ["data-studio-small-chat"], subtree: true });
		return () => watch.disconnect();
	}, [foot]);
	return small;
}

const chatOf = (foot: HTMLElement) => foot.closest<HTMLElement>("[data-attach-drop] > *") ?? undefined;
const nothing = () => {};

/** The line of a desktop's chat outside Coding: marked where it is left out. */
function Line({ foot }: { readonly foot: HTMLElement }) {
	const [wanted] = usePreference(LineShown);
	const leant = useLeantOn(foot, nothing);
	useLayoutEffect(() => {
		const chat = chatOf(foot);
		chat?.toggleAttribute("data-studio-lineless", !wanted && !leant);
		return () => chat?.removeAttribute("data-studio-lineless");
	}, [foot, wanted, leant]);
	return null;
}

function Foot({ foot, phone }: { readonly foot: HTMLElement; readonly phone: boolean }) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	const written = Composer.useValue((value) => value);
	const sheet = useSheet();
	const [open, setOpen] = useState(!empty);
	const [wanted] = usePreference(LineShown);
	/** Back closes it before it leaves the chat. Begun before anything moves, as Pi notes where the chat stands then. */
	const enter = useEffectEvent(() => {
		if (phone) sheet.open("box", { ended: () => close() });
	});
	const leant = useLeantOn(foot, () => enter());
	const keys = useKeysPlace(foot);
	const chat = chatOf(foot);
	const state = open ? "open" : "rest";
	const unread = useUnread(foot.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession);
	useToEnd(foot, chat);
	useLayoutEffect(() => {
		chat?.toggleAttribute("data-studio-unread", unread);
		return () => chat?.removeAttribute("data-studio-unread");
	}, [chat, unread]);

	useLayoutEffect(() => {
		if (chat === undefined) return;
		// The room under its last words is there before the chat gets longer, or Pi takes it for one scrolled away from its end.
		if (state === "rest") chat.style.setProperty("--transcript-dock-overlap", `${ROW}px`);
		chat.dataset.studioChat = state;
		return () => chat.removeAttribute("data-studio-chat");
	}, [chat, state]);
	useLayoutEffect(() => {
		chat?.toggleAttribute("data-studio-line", wanted || leant);
		return () => chat?.removeAttribute("data-studio-line");
	}, [chat, wanted, leant]);
	// At rest it lies over the chat, whose last words end above it: Pi's list keeps that much room at its end.
	useLayoutEffect(() => {
		if (chat === undefined || open) return;
		const measure = () => chat.style.setProperty("--transcript-dock-overlap", `${foot.offsetHeight}px`);
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(foot);
		return () => {
			resized.disconnect();
			chat.style.removeProperty("--transcript-dock-overlap");
		};
	}, [chat, foot, open]);

	const begin = useEffectEvent(() => {
		enter();
		if (open) return;
		// Not only once it is drawn: an iPhone brings its keyboard only for what has the focus by the press's own end.
		if (chat !== undefined) chat.dataset.studioChat = "open";
		setOpen(true);
	});
	/** With words in it only the cursor goes. */
	const close = useEffectEvent(() => {
		if (empty) setOpen(false);
		else sheet.close();
		textOf(foot)?.blur();
	});
	/** Not as something opens over it, which its end would take along: it is in the page's history before that. */
	const leave = useEffectEvent(() => open && !isUnder(foot) && close());
	const write = () => {
		begin();
		toEnd(textOf(foot));
	};

	useEffect(() => {
		if (!open && !leant) sheet.close();
	}, [open, leant, sheet.close]);

	// What a plugin, a quote or a file put into it is there to be seen. Sent, with the cursor elsewhere, it is done with.
	const before = useRef(written);
	/** Emptied by hand it stays open: more is about to be written. */
	const deleted = useRef(false);
	useLayoutEffect(() => {
		if (before.current === written) return;
		before.current = written;
		// Not at once: what is put in may be taken out again by the same press.
		const settled = setTimeout(() => {
			if (!empty) begin();
			else if (!phone && !deleted.current) setOpen(false);
			else if (document.activeElement !== textOf(foot)) leave();
		});
		return () => clearTimeout(settled);
	}, [foot, phone, written, empty]);

	useEffect(() => {
		const listening = new AbortController();
		const { signal } = listening;
		foot.addEventListener("focusin", ({ target }) => phone && target === textOf(foot) && begin(), { signal });
		// With a mouse and keys the cursor alone opens nothing, the first letter does, one still being composed too.
		foot.addEventListener(
			"beforeinput",
			({ inputType, target }) => {
				if (target !== textOf(foot)) return;
				deleted.current = inputType.startsWith("delete");
				if (!deleted.current) begin();
			},
			{ signal },
		);
		foot.addEventListener(
			"focusout",
			() => setTimeout(() => document.hasFocus() && !foot.contains(document.activeElement) && left()),
			{ signal },
		);
		// What stands over the box and is beside it now shows all it has in the open box.
		foot.addEventListener(
			"click",
			({ target }) =>
				target instanceof Element &&
				target.closest("button, a") === null &&
				target.closest("[data-composer] > [data-studio-rests='']") !== null &&
				begin(),
			{ signal },
		);
		const outside = ({ target }: Event) => target instanceof Element && !foot.contains(target) && target;
		chat?.addEventListener(
			"click",
			(event) => {
				const at = outside(event);
				if (at && at.closest("button, a, [role='button'], input, textarea") === null) leave();
			},
			{ signal },
		);
		let from: Touch | undefined;
		chat?.addEventListener(
			"touchstart",
			(event) => {
				from = event.touches[0];
			},
			{ signal, passive: true },
		);
		chat?.addEventListener(
			"touchmove",
			(event) => {
				const now = event.touches[0];
				if (!outside(event) || from === undefined || now === undefined) return;
				if (Math.abs(now.clientY - from.clientY) > SCROLLS) left();
			},
			{ signal, passive: true },
		);
		// The keyboard put down (`keyboard.ts`), which may leave the focus where it is.
		const root = document.documentElement;
		const isUp = () => ["over", "beside"].includes(root.dataset.studioKeyboard ?? "");
		let up = isUp();
		const keyboard = new MutationObserver(() => {
			const was = up;
			up = isUp();
			if (was && !up) leave();
		});
		keyboard.observe(root, { attributes: true, attributeFilter: ["data-studio-keyboard"] });
		signal.addEventListener("abort", () => keyboard.disconnect());
		return () => listening.abort();
	}, [foot, chat, phone]);
	const left = useEffectEvent(() => empty && leave());
	return (
		<>
			{keys === undefined
				? null
				: createPortal(
						<IconButton
							aria-label={t("write")}
							className={styles.keyboard}
							data-studio-write=""
							hierarchy="tertiary"
							onClick={write}
						>
							<KeyboardIcon />
						</IconButton>,
						keys,
					)}
		</>
	);
}

/** The cursor at the end of the box. */
function toEnd(field: HTMLElement | null): void {
	if (field === null) return;
	field.focus({ preventScroll: true });
	getSelection()?.selectAllChildren(field);
	getSelection()?.collapseToEnd();
}

const textOf = (foot: HTMLElement) => foot.querySelector<HTMLElement>("[data-message]");

/** Whether a menu of the box, or a sheet, is over it. The list of sessions is one too, laid out unseen under the page (`slide.ts`). */
const isUnder = (foot: HTMLElement) =>
	foot.querySelector("[aria-expanded='true'], [data-popup-open]") !== null ||
	[...document.querySelectorAll("[role='dialog']")].some(
		(each) => each.checkVisibility({ visibilityProperty: true }) && each.getBoundingClientRect().left >= 0,
	);

/** An element of ours at the start of the box's own buttons: more than two of plugins' go behind a "…" there. */
function useKeysPlace(foot: HTMLElement): HTMLElement | undefined {
	const [place, setPlace] = useState<HTMLElement>();
	useEffect(() => {
		const row = foot.querySelector('[data-composer-field] > [class*="_composer_controls"]');
		if (row === null) return;
		const made = document.createElement("span");
		made.className = styles.keys ?? "";
		row.prepend(made);
		setPlace(made);
		return () => made.remove();
	}, [foot]);
	return place;
}

/** Pi's way to the end of the chat stands in the row beside the box: told where that is, and the row whether it is there. */
function useToEnd(foot: HTMLElement, chat: HTMLElement | undefined): void {
	useLayoutEffect(() => {
		const field = foot.querySelector("[data-composer-field]");
		if (chat === undefined || field === null) return;
		let end: HTMLElement | null = null;
		const place = () => {
			if (end === null) return;
			const [all, box] = [chat.getBoundingClientRect(), field.getBoundingClientRect()];
			end.style.setProperty("--studio-beside", `${all.right - box.left}px`);
			end.style.setProperty("--studio-under", `${all.bottom - box.bottom}px`);
			// What needs all of the row has it alone.
			end.toggleAttribute("data-studio-covered", box.left - all.left < END_ROOM);
		};
		const tell = () => foot.toggleAttribute("data-studio-more-below", end?.hasAttribute("data-shown") ?? false);
		const shown = new MutationObserver(tell);
		// It comes with the list, and is there to see only once that has scrolled.
		const find = () => {
			if (end?.isConnected) return;
			end = chat.querySelector<HTMLElement>("[data-transcript-to-end]");
			shown.disconnect();
			if (end !== null) shown.observe(end, { attributes: true, attributeFilter: ["data-shown"] });
			place();
			tell();
		};
		find();
		chat.addEventListener("scroll", find, { capture: true, passive: true });
		const resized = new ResizeObserver(place);
		resized.observe(field);
		resized.observe(foot);
		return () => {
			chat.removeEventListener("scroll", find, { capture: true });
			shown.disconnect();
			resized.disconnect();
			foot.removeAttribute("data-studio-more-below");
		};
	}, [foot, chat]);
}

/** Whether something is open that stands on the line under the box: it needs the line to stand on. */
function useLeantOn(foot: HTMLElement, begins: () => void): boolean {
	const [leant, setLeant] = useState(false);
	const begin = useEffectEvent(begins);
	useEffect(() => {
		let gone: ReturnType<typeof setTimeout> | undefined;
		const look = () => {
			clearTimeout(gone);
			if (foot.querySelector("[data-composer-footer] [aria-expanded='true']") !== null) {
				begin();
				setLeant(true);
			} else gone = setTimeout(() => setLeant(false), CLOSES_MS);
		};
		const opened = new MutationObserver(look);
		opened.observe(foot, { attributes: true, attributeFilter: ["aria-expanded"], subtree: true });
		return () => {
			clearTimeout(gone);
			opened.disconnect();
		};
	}, [foot]);
	return leant;
}
