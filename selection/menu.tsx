// The menu at the text selected in a conversation. It comes once the selection rests, and goes with it, with Escape and
// once it has done something.
import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-durable";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { SessionMention, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckIcon,
	ErrorIcon,
	ForumIcon,
	LinkIcon,
	MakeElsewhere,
	ReplyIcon,
	useComponent,
	useLocate,
	useMessages,
	usePublicHref,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AskAssistant } from "./assistant.ts";
import { copy } from "./clipboard.ts";
import { composerOf, leaveFor } from "./composers.ts";
import { BeginDictation } from "./dictation.ts";
import { CopyIcon, CopyTextIcon, MicIcon } from "./icons.tsx";
import styles from "./menu.module.css";
import { messages } from "./messages.ts";
import { linesOf, type Selected, type Spot, selectedNow, spotFor, windowOf } from "./selected.ts";
import { quoted } from "./words.ts";

/** How long a selection rests before the menu comes: with keys, and with a finger still moving its handles. */
const RESTS = 200;
const RESTS_TOUCH = 400;
/** How long what was copied is said. */
const SAID = 900;

const isTouch = () => matchMedia("(pointer: coarse)").matches;

export function SelectionMenu() {
	const [selected, setSelected] = useState<Selected>();
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let pressing = false;
		/** Under a finger the menu stays, though its press took the selection: gone before the finger lifts, nothing is pressed. */
		let held = false;
		const look = () => held || setSelected(selectedNow());
		const soon = (rests: number) => {
			clearTimeout(timer);
			timer = setTimeout(look, rests);
		};
		const onChange = () => {
			// A finger's press on the menu can take the selection away first: the menu outlives that press.
			if (isTouch()) return soon(RESTS_TOUCH);
			const now = getSelection();
			if (pressing || now === null || now.isCollapsed) setSelected(undefined);
			if (!pressing) soon(RESTS);
		};
		const onDown = (event: PointerEvent) => {
			held = event.pointerType !== "mouse" && isInMenu(event.target);
			if (event.pointerType !== "mouse" || event.button !== 0 || isInMenu(event.target)) return;
			pressing = true;
			clearTimeout(timer);
			// The selection's own change can come only after the press: until then the menu would act on the words before it.
			setSelected(undefined);
		};
		const onUp = () => {
			if (held) {
				held = false;
				soon(RESTS_TOUCH);
			}
			if (!pressing) return;
			pressing = false;
			// A click on a selection takes it away only after this.
			soon(0);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || document.querySelector("[data-tung-selection]") === null) return;
			// This Escape is the menu's: in the message box it would stop the agent.
			event.preventDefault();
			event.stopPropagation();
			clearTimeout(timer);
			setSelected(undefined);
		};
		document.addEventListener("selectionchange", onChange);
		window.addEventListener("pointerdown", onDown, true);
		window.addEventListener("pointerup", onUp, true);
		window.addEventListener("pointercancel", onUp, true);
		window.addEventListener("keydown", onKey, true);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("selectionchange", onChange);
			window.removeEventListener("pointerdown", onDown, true);
			window.removeEventListener("pointerup", onUp, true);
			window.removeEventListener("pointercancel", onUp, true);
			window.removeEventListener("keydown", onKey, true);
		};
	}, []);
	if (selected === undefined) return null;
	return createPortal(<Placed close={() => setSelected(undefined)} selected={selected} />, document.body);
}

function isInMenu(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest("[data-tung-selection]") !== null;
}

/** The menu where the selection is, also as that scrolls. */
function Placed({ selected, close }: { readonly selected: Selected; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const menu = useRef<HTMLDivElement>(null);
	const [spot, setSpot] = useState<Spot>();
	useLayoutEffect(() => {
		const element = menu.current;
		if (element === null) return;
		const { range, transcript } = selected;
		let frame = 0;
		const place = () => {
			frame = 0;
			const size = { width: element.offsetWidth, height: element.offsetHeight };
			const next = spotFor(linesOf(range), windowOf(transcript), size, isTouch());
			setSpot((before) => (before?.x === next?.x && before?.y === next?.y ? before : next));
		};
		const soon = () => {
			frame ||= requestAnimationFrame(place);
		};
		place();
		// Its own size changes too, as the ways it offers become known.
		const sizes = new ResizeObserver(soon);
		sizes.observe(element);
		sizes.observe(transcript);
		window.addEventListener("scroll", soon, true);
		window.addEventListener("resize", soon);
		return () => {
			cancelAnimationFrame(frame);
			sizes.disconnect();
			window.removeEventListener("scroll", soon, true);
			window.removeEventListener("resize", soon);
		};
	}, [selected]);
	return (
		<div
			aria-label={t("menu")}
			className={styles.menu}
			data-placed={spot !== undefined}
			data-tung-selection=""
			// A press here leaves the selection, and the focus, where they are.
			onMouseDown={(event) => event.preventDefault()}
			ref={menu}
			role="toolbar"
			style={spot && { transform: `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)` }}
		>
			<Ways close={close} key={selected.markdown} selected={selected} />
		</div>
	);
}

function Ways({ selected, close }: { readonly selected: Selected; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const { session, conversation } = selected;
	const write = composerOf(session, conversation);
	const quote = `${quoted(selected.markdown)}\n\n`;
	return (
		<>
			{session === undefined ? null : (
				<BeginDictation conversation={conversation} session={session}>
					{(begin) => (
						<Way
							label={t("dictate")}
							name="dictate"
							press={() => {
								begin(quote);
								close();
								getSelection()?.removeAllRanges();
							}}
							short={t("dictateShort")}
						>
							<MicIcon />
						</Way>
					)}
				</BeginDictation>
			)}
			{write === undefined ? null : (
				<Way
					label={t("quote")}
					name="quote"
					press={() => {
						write([quote]);
						close();
					}}
				>
					<ReplyIcon className={styles.forward} />
				</Way>
			)}
			<AskAssistant session={session}>
				{(ask, him) => (
					<Way
						label={t("ask", him.name)}
						name="ask"
						press={() => {
							close();
							// First, as it would take the cursor out of his box again.
							getSelection()?.removeAllRanges();
							ask(quote);
						}}
					>
						{him.face}
					</Way>
				)}
			</AskAssistant>
			{session === undefined ? null : <NewSession close={close} quote={quote} session={session} />}
			<CopyWay close={close} label={t("copy")} name="copy" run={() => copy(selected.markdown, selected)}>
				<CopyIcon />
			</CopyWay>
			{/* A phone's own menu has a Copy too, and room for five of ours. */}
			{isTouch() ? null : (
				<CopyWay
					close={close}
					label={t("copyText")}
					name="copy-text"
					run={() => copy(selected.text, { parts: selected.textParts })}
				>
					<CopyTextIcon />
				</CopyWay>
			)}
			{session === undefined || selected.entry === undefined ? null : (
				<CopyLink close={close} selected={selected} session={session} />
			)}
		</>
	);
}

/** Opens a new session beside this one, its message begun with the quote and where it is from. */
function NewSession({
	session,
	quote,
	close,
}: {
	readonly session: SessionId;
	readonly quote: string;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const start = useRegistry(MakeElsewhere)?.get(SessionWorkspace.name);
	const located = useLocate(useMemo(() => ({ kind: "workspace", workspace: session }) as const, [session]));
	const path = located.kind === "ready" ? located.path : [];
	const [place, own] = [path.at(-2), path.at(-1)];
	if (start === undefined || place === undefined || !place.present || own === undefined) return null;
	return (
		<Way
			label={t("newSession")}
			name="new-session"
			press={() => {
				const from = { ...mentionPart(SessionMention, { session }, own.name), id: crypto.randomUUID() };
				leaveFor(place.workspace, [t("from"), from, `:\n\n${quote}`]);
				close();
				getSelection()?.removeAllRanges();
				start.open(place.workspace);
			}}
		>
			<ForumIcon />
		</Way>
	);
}

function CopyLink({
	selected,
	session,
	close,
}: {
	readonly selected: Selected;
	readonly session: SessionId;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useComponent(TranscriptEntryLink) !== undefined;
	const publicHref = usePublicHref();
	if (!links || publicHref === undefined) return null;
	return (
		<TranscriptEntryLink conversation={selected.conversation} entry={selected.entry as EntryId} session={session}>
			{(href) => (
				<CopyWay close={close} label={t("copyLink")} name="copy-link" run={() => copy(publicHref(href))}>
					<LinkIcon />
				</CopyWay>
			)}
		</TranscriptEntryLink>
	);
}

/** A way that copies, says so for a moment, and closes the menu. */
function CopyWay({
	run,
	close,
	label,
	name,
	children,
}: {
	readonly run: () => Promise<boolean>;
	readonly close: () => void;
	readonly label: string;
	readonly name: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [done, setDone] = useState<boolean>();
	const latest = useRef(close);
	latest.current = close;
	useEffect(() => {
		if (done !== true) return;
		const timer = setTimeout(() => latest.current(), SAID);
		return () => clearTimeout(timer);
	}, [done]);
	const said = done === undefined ? label : t(done ? "copied" : "copyFailed");
	return (
		<Way label={said} name={name} press={() => void run().then(setDone)}>
			{done === undefined ? children : done ? <CheckIcon /> : <ErrorIcon />}
		</Way>
	);
}

function Way({
	label,
	short,
	name,
	press,
	children,
}: {
	readonly label: string;
	/** Said beside its sign where there is no pointer to rest on it. */
	readonly short?: string;
	readonly name: string;
	readonly press: () => void;
	readonly children: ReactNode;
}) {
	return (
		<span>
			<Tooltip.Root disabled={isTouch()}>
				<Tooltip.Trigger
					render={
						<IconButton
							aria-label={label}
							data-tung-selection-way={name}
							density="compact"
							hierarchy="tertiary"
							onClick={press}
						/>
					}
				>
					{children}
					{short === undefined ? null : <span className={styles.short}>{short}</span>}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner>
						<Tooltip.Popup>{label}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		</span>
	);
}
