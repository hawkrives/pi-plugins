// Beside a session: the plan its agent handed over, drawn, with a comment button on each part. Comments show under the
// part they are on, and go to the agent together at the end, with the verdict.

import { MarkdownBlock, MarkdownRoot, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { Button, Dropdown, IconButton, Stack, TextArea } from "@earendil-works/elanor-react";
import type { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ChatBubbleIcon,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	slotOf,
	TitleRow,
	useAction,
	useHeld,
	useHost,
	useMessages,
	usePageSlot,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { LoadingStatus, NotReady, PageColumn, READING, Secondary } from "../shared/page.tsx";
import { type Note, type Plan, PlanReview, TEXT_MAX, WORDS_MAX } from "./contract.ts";
import type { HeldReview } from "./contract.web.ts";
import { type Draft, Drafts, type Writing } from "./drafts.ts";
import { FinishSheet } from "./finish.tsx";
import { type Changed, changesIn, diff, linesOf, linesSelected, type Piece, piecesOf } from "./lines.ts";
import { ADDED, CODE, REMOVED } from "./look.ts";
import { messages } from "./messages.ts";
import { Quote } from "./sent.tsx";

const READ = ["plans", "notes"] as const;

export function PlanReviewPane({ session, route }: SidePartProps<DocumentId | undefined>) {
	const { t } = useMessages(messages);
	const hold = useHeld(PlanReview, { session }, READ);
	if (hold.kind !== "ready") return <NotReady holds={[hold]} loading={t("loading")} />;
	const { plans, notes } = hold.held.data;
	const plan = plans.find((each) => each.plan === route.value) ?? plans[0];
	return (
		<PageColumn>
			<div data-plan-pane>
				{plan === undefined ? (
					<Secondary>{t("none")}</Secondary>
				) : (
					<PlanOnReview
						choice={
							plans.length < 2 ? null : <PlanChoice onPick={route.replace} plans={plans} value={plan.plan} />
						}
						key={plan.plan}
						notes={notes.filter((note) => note.plan === plan.plan)}
						plan={plan}
						review={hold.held.plain}
					/>
				)}
			</div>
		</PageColumn>
	);
}

function PlanChoice({
	plans,
	value,
	onPick,
}: {
	readonly plans: readonly Plan[];
	readonly value: DocumentId;
	readonly onPick: (plan: DocumentId) => void;
}) {
	const { t } = useMessages(messages);
	const items = plans.map(({ plan, name }) => ({ value: plan, label: name }));
	return (
		<Dropdown.Root items={items} onValueChange={(next) => next !== null && onPick(next)} value={value}>
			<Dropdown.Trigger aria-label={t("choose")} data-plan-choice density="compact">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** Two rounds' texts, and why they can't be read. `since` 0 reads as nothing. */
function useTexts(review: HeldReview, { plan, round, since }: Plan) {
	const action = useAction(review);
	const [texts, setTexts] = useState<{ readonly round: number; readonly now: string; readonly before: string }>();
	const read = useEffectEvent(async () => {
		// A version may come in while the one before is read.
		const result = await action.overlap(async (ctx) => {
			const [now, before] = await Promise.all([
				review.text({ plan, round }, ctx),
				since === 0 ? "" : review.text({ plan, round: since }, ctx),
			]);
			return { round, now, before };
		});
		if (result.kind !== "done") return;
		const read = result.value;
		setTexts((shown) => (shown !== undefined && shown.round > read.round ? shown : read));
	});
	// A round's text never changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a newer round is read anew.
	useEffect(() => {
		void read();
	}, [round]);
	return { texts, error: action.error };
}

function PlanOnReview({
	review,
	plan,
	notes,
	choice,
}: {
	readonly review: HeldReview;
	readonly plan: Plan;
	readonly notes: readonly Note[];
	readonly choice: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { texts, error } = useTexts(review, plan);
	// The version before stays on screen until the newer one is read.
	return (
		<Stack align="stretch" gap="medium">
			{choice}
			{texts === undefined ? (
				<LoadingStatus label={error === undefined ? t("loading") : undefined} />
			) : (
				<Reading named={choice === null} notes={notes} plan={plan} review={review} texts={texts} />
			)}
			<ErrorLine text={error} />
		</Stack>
	);
}

/** Stays at the top, so that a selection far down can be commented on and the review ended from anywhere. */
const BAR: CSSProperties = {
	background: "var(--semantic-color-background-canvas)",
	insetBlockStart: 0,
	paddingBlock: "var(--semantic-dimension-space-padding-small)",
	position: "sticky",
	zIndex: 1,
};

function Reading({
	review,
	plan,
	notes,
	texts,
	named,
}: {
	readonly review: HeldReview;
	readonly plan: Plan;
	readonly notes: readonly Note[];
	readonly texts: { readonly round: number; readonly now: string; readonly before: string };
	/** Whether the plan's name has to be said: the choice among several says it. */
	readonly named: boolean;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const sheet = useSheet();
	const body = useRef<HTMLDivElement>(null);
	const heading = useRef<HTMLDivElement>(null);
	const { now, before } = texts;
	const { settled, open } = useMarkdownBlocks(now);
	const pieces = useMemo(() => piecesOf(now, [...settled, ...open]), [now, settled, open]);
	const { changed, gone } = useMemo(
		() => changesIn(pieces, plan.since === 0 ? [] : diff(before, now)),
		[pieces, plan.since, before, now],
	);

	const [stored] = usePageSlot(Drafts, plan.plan);
	const slot = useMemo(() => slotOf(host, Drafts, plan.plan), [host, plan.plan]);
	const [unsaved, setUnsaved] = useState(false);
	const draft = (change: Partial<Draft>) => setUnsaved(!slot.set({ ...slot.read(), ...change }));

	const waits = plan.verdict === "";
	const { whole } = stored;
	const writing = waits ? stillOn(stored.writing, notes) : null;
	const selected = useSelected(body, pieces, now);
	/** Starts on `next`, unless something else is being written: then goes back to that, which a start would throw away. */
	const start = (next: Writing) => {
		const was = notes.find(({ note }) => note === writing?.note)?.text ?? "";
		if (writing === null || writing.text.trim() === was) return draft({ writing: next });
		const form = heading.current?.parentElement?.querySelector<HTMLElement>("[data-plan-form] textarea");
		form?.scrollIntoView({ block: "center" });
		form?.focus({ preventScroll: true });
	};
	const write = (on: Pick<Writing, "start" | "end"> & Partial<Writing>) =>
		start({ note: "", round: texts.round, words: "", text: "", quote: quoteOf(linesOf(now, on)), ...on });
	const edit = ({ note, round, start: first, end, words, text, quote }: Note) =>
		start({ note, round, start: first, end, words, text, quote: quoteOf(quote) });
	const focusOn = (start: number) => {
		const at = pieces.find(({ last }) => last >= start)?.first;
		const button = body.current?.querySelector<HTMLElement>(`[data-plan-part="${at}"] [data-plan-comment]`);
		(button ?? heading.current)?.focus();
	};
	const formOf = (shown: Writing) => (
		<NoteForm
			adrift={shown.round !== texts.round}
			key={`${shown.note}:${shown.round}:${shown.start}-${shown.end}`}
			onChange={(text) => draft({ writing: { ...shown, text } })}
			onDone={() => {
				draft({ writing: null });
				body.current?.ownerDocument.getSelection()?.removeAllRanges();
				focusOn(shown.start);
			}}
			review={review}
			unsaved={unsaved}
			writing={shown}
			plan={plan.plan}
		/>
	);
	const noteOf = (note: Note, quote: string) =>
		writing?.note === note.note ? (
			<div key={note.note}>{formOf(writing)}</div>
		) : (
			<NoteCard
				adrift={note.round !== texts.round}
				key={note.note}
				note={note}
				onEdit={waits ? () => edit(note) : undefined}
				onRemoved={() => focusOn(note.start)}
				quote={quote}
				review={review}
			/>
		);
	/** What stands under the part whose lines hold `end`, or under the last one. */
	const under = (at: number, { round, end }: { readonly round: number; readonly end: number }) =>
		round === texts.round &&
		at ===
			Math.max(
				0,
				pieces.findIndex(({ last }) => last >= end),
			);
	const adrift = notes.filter((note) => note.round !== texts.round);
	// A change of a note is written in its place; what is new on an older version has none.
	const lost = writing !== null && writing.note === "" && writing.round !== texts.round ? writing : undefined;
	const changes = changed.size + gone.size;
	const next = useRef(0);
	const toNext = () => {
		const marks =
			body.current?.querySelectorAll<HTMLElement>("[data-plan-changed], [data-plan-new], [data-plan-gone]") ?? [];
		const mark = marks[next.current++ % Math.max(1, marks.length)];
		mark?.scrollIntoView({ block: "center" });
		(mark?.querySelector("summary") ?? mark)?.focus({ preventScroll: true });
	};
	const stands = plan.verdict === "" ? t("waits") : t(plan.verdict === "approved" ? "approved" : "changes", plan.by);

	return (
		<>
			<div data-plan-heading ref={heading} tabIndex={-1}>
				{named ? <TitleRow level={2} name={plan.name} /> : null}
				<Secondary>{`${t("round", texts.round)} · ${stands}`}</Secondary>
				{waits ? null : <Secondary>{t("settled")}</Secondary>}
			</div>
			{waits ? (
				<div style={BAR}>
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<Button data-plan-finish onClick={() => sheet.open("finish")}>
							{notes.length === 0 ? t("finish") : t("finishWith", notes.length)}
						</Button>
						{selected === undefined || writing !== null ? null : (
							<Button
								data-plan-comment-selection
								hierarchy="secondary"
								onClick={() => write(selected)}
								// A press would end the selection first.
								onPointerDown={(event) => event.preventDefault()}
							>
								{t("commentSelection")}
							</Button>
						)}
						{changes === 0 ? null : (
							<Button data-plan-next hierarchy="tertiary" onClick={toNext}>
								{t("nextChange")}
							</Button>
						)}
					</Stack>
				</div>
			) : null}
			{plan.since === 0 ? null : (
				<Secondary>{changes === 0 ? t("unchanged") : t("changedParts", changes)}</Secondary>
			)}
			{adrift.length === 0 && lost === undefined ? null : (
				<Stack align="stretch" data-plan-adrift gap="small">
					<strong>{t("moved")}</strong>
					<Secondary>{t("movedHint")}</Secondary>
					{adrift.map((note) => noteOf(note, note.words || note.quote))}
					{lost === undefined ? null : formOf(lost)}
				</Stack>
			)}
			<div data-selectable ref={body} style={{ WebkitUserSelect: "text", userSelect: "text" }}>
				<Stack align="stretch" gap="small">
					{pieces.map((piece, at) => (
						<Part
							changed={changed.get(at)}
							gone={gone.get(at)}
							key={piece.first}
							onComment={waits ? () => write({ start: piece.first, end: piece.last }) : undefined}
							piece={piece}
						>
							{notes.filter((note) => under(at, note)).map((note) => noteOf(note, note.words))}
							{writing !== null && writing.note === "" && under(at, writing) ? formOf(writing) : null}
						</Part>
					))}
					<Gone lines={gone.get(pieces.length)} />
				</Stack>
			</div>
			{sheet.isOpen("finish") ? (
				<FinishSheet
					notes={notes}
					onClose={sheet.close}
					onSent={() => {
						draft({ whole: "" });
						sheet.close();
						heading.current?.focus();
					}}
					onWhole={(next) => draft({ whole: next })}
					plan={{ ...plan, round: texts.round }}
					review={review}
					unadded={writing !== null && writing.text.trim() !== ""}
					whole={whole}
				/>
			) : null}
		</>
	);
}

/** As much of a quote as a draft keeps. */
const quoteOf = (lines: string) => lines.slice(0, WORDS_MAX);

/** What is being written. A change of a comment that is gone, as one sent from another window, is a new comment. */
const stillOn = (writing: Writing | null, notes: readonly Note[]): Writing | null =>
	writing === null || writing.note === "" || notes.some(({ note }) => note === writing.note)
		? writing
		: { ...writing, note: "" };

/** The lines and words selected in the plan, while some are. */
function useSelected(body: RefObject<HTMLDivElement | null>, pieces: readonly Piece[], text: string) {
	const [selected, setSelected] = useState<Pick<Writing, "start" | "end" | "words">>();
	const look = useEffectEvent(() => {
		const root = body.current;
		const selection = root?.ownerDocument.getSelection();
		if (root == null || selection == null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
		const range = selection.getRangeAt(0);
		const drawnAt = (node: Node) => {
			const element = (node instanceof Element ? node : node.parentElement)?.closest("[data-plan-drawn]");
			return element != null && root.contains(element) ? element : undefined;
		};
		const [from, to] = [drawnAt(range.startContainer), drawnAt(range.endContainer)];
		const pieceOf = (drawn: Element | undefined) =>
			pieces.find(({ first }) => String(first) === drawn?.getAttribute("data-plan-drawn"));
		const [start, end] = [pieceOf(from), pieceOf(to)];
		const words = selection.toString().replace(/\s+/g, " ").trim();
		if (from === undefined || start === undefined || end === undefined || words === "") return undefined;
		const before = range.cloneRange();
		before.setStart(from, 0);
		before.setEnd(range.startContainer, range.startOffset);
		const source = text.split("\n").slice(start.first - 1, end.last);
		const found = linesSelected(source, words, before.toString());
		return {
			start: start.first + (found?.from ?? 0),
			end: found === undefined ? end.last : start.first + found.to,
			words: words.slice(0, WORDS_MAX),
		};
	});
	useEffect(() => {
		const page = body.current?.ownerDocument;
		if (page === undefined) return;
		const changed = () => {
			const next = look();
			setSelected((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
		};
		page.addEventListener("selectionchange", changed);
		return () => page.removeEventListener("selectionchange", changed);
	}, [body]);
	return selected;
}

/** The plan's check boxes show its steps: a tick here would change nothing. */
const TASKS = { ticked: new Map<number, boolean>(), onChange: () => {} };

function Part({
	piece: { block, first, last },
	changed,
	gone,
	onComment,
	children,
}: {
	readonly piece: Piece;
	readonly changed: Changed | undefined;
	readonly gone: readonly string[] | undefined;
	/** None once the plan has its verdict. */
	readonly onComment: (() => void) | undefined;
	/** The comments on it. */
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const edge = changed === undefined ? "transparent" : "var(--semantic-color-border-information)";
	return (
		<>
			<Gone lines={gone} />
			<Stack
				align="stretch"
				data-plan-part={first}
				gap="xSmall"
				style={{
					borderInlineStart: `var(--semantic-dimension-border-width-medium) solid ${edge}`,
					paddingInlineStart: "var(--semantic-dimension-space-padding-small)",
				}}
			>
				<Stack align="start" direction="row" gap="xSmall">
					<div data-plan-drawn={first} style={{ flex: 1, minInlineSize: 0 }}>
						<MarkdownRoot tasks={TASKS}>
							<MarkdownBlock block={block} />
						</MarkdownRoot>
					</div>
					{onComment === undefined ? null : (
						<IconButton
							aria-label={t("comment", first, last)}
							data-plan-comment
							density="default"
							hierarchy="tertiary"
							onClick={onComment}
							style={{ color: "var(--semantic-color-icon-secondary)" }}
						>
							<ChatBubbleIcon />
						</IconButton>
					)}
				</Stack>
				{changed === undefined ? null : <Change changed={changed} />}
				{children}
			</Stack>
		</>
	);
}

function Change({ changed: { fresh, lines } }: { readonly changed: Changed }) {
	const { t } = useMessages(messages);
	if (fresh) {
		return (
			<div data-plan-new tabIndex={-1}>
				<Secondary>{t("fresh")}</Secondary>
			</div>
		);
	}
	return (
		<details data-plan-changed>
			<summary>{t("changed")}</summary>
			{lines.map(({ kind, text, old, now }) => (
				<div key={`${kind}:${old}:${now}`} style={{ ...CODE, ...(kind === "added" ? ADDED : REMOVED) }}>
					{`${kind === "added" ? "+" : "−"} ${text}`}
				</div>
			))}
		</details>
	);
}

function Gone({ lines }: { readonly lines: readonly string[] | undefined }) {
	const { t } = useMessages(messages);
	if (lines === undefined) return null;
	return (
		<details data-plan-gone>
			<summary>{t("gone")}</summary>
			<div style={{ ...CODE, ...REMOVED }}>{lines.map((line) => `− ${line}`).join("\n")}</div>
		</details>
	);
}

const CARD: CSSProperties = {
	background: "var(--semantic-color-background-surface)",
	border: "var(--semantic-dimension-border-width-default) solid var(--semantic-color-border-secondary)",
	borderRadius: "var(--semantic-dimension-radius-medium)",
	padding: "var(--semantic-dimension-space-padding-small)",
};

function NoteCard({
	review,
	note: { note, round, text, start, end },
	adrift,
	quote,
	onEdit,
	onRemoved,
}: {
	readonly review: HeldReview;
	readonly note: Note;
	/** The plan has changed where it is. */
	readonly adrift: boolean;
	/** The words it is on, where its place doesn't show them. */
	readonly quote: string;
	readonly onEdit: (() => void) | undefined;
	readonly onRemoved: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(review);
	const remove = async () => {
		const result = await action.run((ctx) => review.remove({ note }, ctx));
		if (result.kind === "done") onRemoved();
	};
	return (
		<div data-plan-note style={CARD}>
			<Stack align="start" direction="row" gap="xSmall">
				<Stack align="stretch" gap="xSmall" style={{ flex: 1, minInlineSize: 0 }}>
					<Secondary>{adrift ? t("onOld", start, end, round) : t("on", start, end)}</Secondary>
					{quote === "" ? null : <Quote text={quote} />}
					<div style={READING}>{text}</div>
				</Stack>
				{onEdit === undefined ? null : (
					<IconButton
						aria-label={t("edit")}
						data-plan-note-edit
						density="default"
						hierarchy="tertiary"
						onClick={onEdit}
					>
						<EditIcon />
					</IconButton>
				)}
				<IconButton
					aria-label={t("remove")}
					data-plan-note-remove
					density="default"
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={remove}
				>
					<DeleteIcon />
				</IconButton>
			</Stack>
			<ErrorLine text={action.error} />
		</div>
	);
}

function NoteForm({
	review,
	plan,
	writing: { note, round, start, end, words, quote, text },
	adrift,
	unsaved,
	onChange,
	onDone,
}: {
	readonly review: HeldReview;
	readonly plan: DocumentId;
	readonly writing: Writing;
	/** The plan has changed where it is. */
	readonly adrift: boolean;
	readonly unsaved: boolean;
	readonly onChange: (text: string) => void;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(review);
	const blank = text.trim() === "";
	const save = async () => {
		if (blank || action.pending) return;
		const said = text.trim();
		const result = await action.run((ctx) =>
			note === ""
				? review.add({ plan, round, start, end, words, text: said }, ctx)
				: review.edit({ note, text: said }, ctx),
		);
		if (result.kind === "done") onDone();
	};
	return (
		<div data-plan-form style={CARD}>
			<Stack align="stretch" gap="small">
				<Secondary>{adrift ? t("onOld", start, end, round) : t("on", start, end)}</Secondary>
				{words === "" && !adrift ? null : <Quote text={words || quote} />}
				<TextArea
					aria-label={t("note")}
					autoFocus
					maxLength={TEXT_MAX}
					onKeyDown={(event) => {
						if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
						event.preventDefault();
						void save();
					}}
					onValueChange={(value: string) => onChange(value)}
					placeholder={t("note")}
					rows={3}
					value={text}
				/>
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-plan-form-save disabled={blank} onClick={save} pending={action.pending}>
						{t(note === "" ? "add" : "save")}
					</Button>
					<Button disabled={action.pending} hierarchy="tertiary" onClick={onDone}>
						{t("cancel")}
					</Button>
				</Stack>
				{unsaved ? <Secondary>{t("unsaved")}</Secondary> : null}
				<ErrorLine text={action.error} />
			</Stack>
		</div>
	);
}
