// What comes from anyone but a person, quietly: another session's agent, a subagent, a plugin's news. By Pi's own Detail
// level it takes no room at all (Answers only, Standard) or is a line (With thinking, Every step) that says who, and in
// a few words what, with the time; a press unfolds the whole of it in its place, with the way to who sent it. Pi
// draws the message; this stands where it says who sent it, and the rest of the message follows it (`quiet.module.css`).
// A person's message, and what failed, stay as Pi has them, and what a plugin draws itself stays the plugin's.
import { Message } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type EntriesPage } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChatBubbleIcon,
	type ConversationView,
	createPortal,
	type EntryRecord,
	ExpandMoreIcon,
	ForumIcon,
	ShapesIcon,
	SmartToyIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type SenderLineProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { type MouseEvent as Press, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { DetailLevel, showsAll } from "../shared/detail.ts";
import { plain } from "./doing.ts";
import { bringInSight } from "./in-sight.ts";
import { messages } from "./messages.ts";
import { OwnFace } from "./own-faces.tsx";
import styles from "./quiet.module.css";
import { leaveRows, onRuns, runsShown, setQuiet, threadOf, watchRows } from "./quiet-rows.ts";
import { Named } from "./sender.tsx";

type Sender = SenderLineProps["sender"];
type Quiet = Exclude<Sender, { readonly kind: "person" }>;

/** The lines unfolded, by conversation and entry: they stay so while the page is open, wherever the person goes. */
const unfolded = new Set<string>();

export function QuietSender({ sender }: SenderLineProps) {
	if (sender.kind === "person") return <Named sender={sender} />;
	// A failure is for the person to see.
	if (sender.kind === "subagent" && sender.outcome === "failed") return <Named sender={sender} />;
	if (sender.kind !== "agent" || sender.title === undefined) return <QuietLine sender={sender} />;
	// One with a face of its own speaks for itself: seen as a person's message is.
	return (
		<OwnFace mood="wants" sender={sender.title} size={20}>
			{(face) =>
				face === undefined ? (
					<QuietLine sender={sender} />
				) : (
					<Named face={<span className={styles.face}>{face}</span>} sender={sender} />
				)
			}
		</OwnFace>
	);
}

/** What the page has around the line, once it is on it. */
type Around = {
	readonly key: string | undefined;
	/** The words of the message; `undefined` where a plugin draws it. */
	readonly words: string | undefined;
	readonly waits: boolean;
};

function QuietLine({ sender }: { readonly sender: Quiet }) {
	const { t } = useMessages(messages);
	const line = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const [around, setAround] = useState<Around>();
	const [open, setOpen] = useState(false);
	const pressed = useRef(false);
	useLayoutEffect(() => {
		const at = line.current;
		if (at === null) return;
		const anchor = at.closest<HTMLElement>("[data-scroll-anchor]")?.dataset.scrollAnchor ?? "";
		const key = anchor.startsWith("entry:") ? `${threadOf(at)}:${anchor}` : undefined;
		const rest = [...(at.parentElement?.children ?? [])].filter((each) => each !== at);
		const drawn = rest.some((each) => each.hasAttribute("data-transcript-drawn"));
		const text = rest.find((each) => each.id !== "");
		// Pi unfolds a long message that is jumped to by the button that names its text: this is the one now.
		if (text !== undefined) button.current?.setAttribute("aria-controls", text.id);
		setAround({
			key,
			words: drawn ? undefined : plain((text ?? rest[0])?.textContent ?? ""),
			waits: at.closest("[data-pending]") !== null,
		});
		setOpen(key !== undefined && unfolded.has(key));
		// Before the list measures its rows, not only before they are painted: one that shrinks after leaves its end.
		if (drawn) at.removeAttribute("data-quiet-line");
		watchRows(at);
	}, []);
	const drawn = around !== undefined && around.words === undefined;
	useLayoutEffect(() => {
		if (around !== undefined && line.current !== null) watchRows(line.current);
	}, [around]);
	useLayoutEffect(() => {
		const row = open && pressed.current ? line.current?.closest<HTMLElement>("[data-scroll-anchor]") : undefined;
		if (row) bringInSight(row);
	}, [open]);
	if (drawn) return <Named mark={line} sender={sender} />;
	const press = ({ currentTarget }: Press) => {
		pressed.current = true;
		// By what it says and not by turning it: a jump to the message may press it twice before it is drawn anew.
		const now = currentTarget.getAttribute("aria-expanded") !== "true";
		if (around?.key !== undefined) unfolded[now ? "add" : "delete"](around.key);
		setOpen(now);
	};
	const Icon = sender.kind === "plugin" ? ShapesIcon : sender.kind === "agent" ? ChatBubbleIcon : SmartToyIcon;
	return (
		<div className={styles.line} data-quiet-line="" data-studio-said={open ? "open" : "folded"} ref={line}>
			<button aria-expanded={open} className={styles.press} onClick={press} ref={button} type="button">
				<Icon />
				<Message.Sender className={styles.words} render={<span />}>
					<Words of={sender} said={around?.words ?? ""} />
				</Message.Sender>
				<span className={styles.time}>
					{" · "}
					{around?.waits === true ? t("quietWaits") : <Message.Time className={styles.clock} />}
				</span>
				<ExpandMoreIcon />
			</button>
			{open && around?.key !== undefined ? <Way entry={around.key} sender={sender} /> : null}
		</div>
	);
}

/** Who, and what in a few words: an agent's are its own to say once it is unfolded, a plugin's are the news. */
function Words({ of: sender, said: words }: { readonly of: Quiet; readonly said: string }): string {
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "agent":
			return sender.title === undefined ? words || t("quietNote") : t("quietFrom", sender.title);
		case "subagent":
			return sender.outcome === "answered"
				? t("quietDone", sender.name)
				: sender.outcome === "stopped"
					? t("quietStopped", sender.name)
					: t("quietFrom", sender.name);
		case "plugin":
			// Words that begin with its name say it already.
			return words === "" || words.startsWith(sender.name) ? words || sender.name : `${sender.name}: ${words}`;
	}
}

/** The way to who sent it: the other session, or a subagent's view. */
function Way({ sender, entry }: { readonly sender: Quiet; readonly entry: string }) {
	const { t } = useMessages(messages);
	const open = useOpenConversation();
	if (sender.kind === "agent" && sender.title !== undefined) return <SessionWay entry={entry} />;
	if (sender.kind !== "subagent" || open === undefined) return null;
	return (
		<button className={styles.way} data-studio-way="" onClick={() => open(sender.conversation)} type="button">
			{t("open")}
		</button>
	);
}

const VIEW = ["view"] as const;

/** Pi says a message's session by name alone here: which one it is stands in the entry, as the page or Pi has it. */
function SessionWay({ entry }: { readonly entry: string }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [where = "", number = ""] = entry.split(":entry:");
	const [session = "", conversation = ""] = where.split("/");
	const at = { session: sessionOf(session as WorkspaceId), conversation: conversation as ConversationKey };
	const hold = useHeld(AgentConversation, at, VIEW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const read = held?.can.read;
	const { overlap } = useAction(read);
	const [asked, setAsked] = useState<SessionId>();
	const known = senderIn((held?.data.view as ConversationView | null | undefined)?.entries ?? [], number) ?? asked;
	useEffect(() => {
		if (read === undefined || known !== undefined) return;
		const id = Number(number) as EntryRecord["id"];
		void overlap((ctx) => read.entries({ minEntry: id, maxEntry: id, limit: 1 }, ctx)).then((reply) => {
			if (reply.kind === "done") setAsked(senderIn((reply.value as EntriesPage).items as EntryRecord[], number));
		});
	}, [read, known, number, overlap]);
	if (known === undefined) return null;
	return (
		<a
			className={styles.way}
			data-studio-way=""
			href={links.href({ kind: "workspace", workspace: known as unknown as WorkspaceId })}
		>
			{t("open")}
		</a>
	);
}

function senderIn(entries: readonly EntryRecord[], number: string): SessionId | undefined {
	const author = inputAuthor(entries.find(({ id }) => String(id) === number));
	return author?.kind === "agent" ? author.session : undefined;
}

/** Over each run of quiet lines, how many they are: one line in their place until it is pressed. */
export function QuietRuns() {
	const { t } = useMessages(messages);
	const runs = useSyncExternalStore(onRuns, runsShown);
	const [level] = usePreference(DetailLevel);
	const quiet = !showsAll(level);
	useLayoutEffect(() => {
		setQuiet(quiet);
		document.documentElement.toggleAttribute("data-studio-quiet", quiet);
		return () => document.documentElement.removeAttribute("data-studio-quiet");
	}, [quiet]);
	useEffect(() => leaveRows, []);
	return runs.map(({ key, place, count, time, shown, press }) =>
		createPortal(
			<button
				aria-expanded={shown}
				className={styles.press}
				data-studio-updates={count}
				onClick={press}
				type="button"
			>
				<ForumIcon />
				<span className={styles.words}>{t("quietUpdates", count)}</span>
				{time === "" ? null : (
					<span className={styles.time}>
						{" · "}
						{time}
					</span>
				)}
				<ExpandMoreIcon />
			</button>,
			place,
			key,
		),
	);
}
