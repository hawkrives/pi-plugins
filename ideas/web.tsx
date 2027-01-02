// The Ideas page: the open ideas by clone, one read in full in a sheet, and the person's own changes to them. A tile on
// Home and a button in the coding app's sidebar lead to it.

import { Button, Field, Heading, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	type AppProps,
	appView,
	CheckRow,
	ErrorLine,
	homePath,
	navigate,
	type RequestFormProps,
	RowList,
	requestForm,
	SheetFrame,
	type ThingViewProps,
	TitleRow,
	thingPage,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
	useThing,
	useWorkspace,
	ValueRow,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ClonePicker, LoadingStatus, NotReady, PageColumn, READING, Secondary } from "../shared/page.tsx";
import { type FoundRepo, TasksHome, TasksKind } from "../tasks/contract.ts";
import { Chat } from "./chat.tsx";
import {
	type Content,
	type DropInput,
	DropRequest,
	type EditInput,
	EditRequest,
	type Idea,
	IdeasApp,
	IdeasHome,
	IdeasKind,
	TEXT_MAX,
	TITLE_MAX,
} from "./contract.ts";
import { IdeasIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { ARM_AFTER, place, problem, promptOf, revealed, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";
import { Questions } from "./questions.tsx";
import { type At, ideasRoute, LIST } from "./route.ts";
import { isProject } from "./shared.ts";
import { Suggestions } from "./suggestions.tsx";
import { Conflicts, NO_DRAFT, SyncLine, SyncSettings, usePeer, useSyncNow } from "./sync.tsx";

const READ = ["open", "ended", "chats", "suggestions", "questions", "sync", "conflicts"] as const;
const TASKS_READ = [] as const;
const HOME_READ = ["thing"] as const;
const CHAT_READ = ["info"] as const;
const NOTHING = [] as const;

/** Older ideas are folded away. */
const OLD_AFTER = 60 * 24 * 60 * 60 * 1000;

export default defineFacet((_host, self) => {
	thingPage(self, IdeasKind, {
		title: messages.message("title"),
		icon: IdeasIcon,
		views: [],
		configuration: true,
	});
	appView(self, {
		id: IdeasApp,
		title: messages.message("title"),
		icon: IdeasIcon,
		component: IdeasPage,
		route: ideasRoute,
	});
	homePart(self, { slot: "tile", part: ideasPlugin.id("tile"), component: IdeasTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: ideasPlugin.id("rail"), order: 4, component: RailButton },
	]);
	requestForm(self, EditRequest, EditForm);
	requestForm(self, DropRequest, DropForm);
	self.contribute(Translations, messages.translations);
});

/** What an agent's edit changes, each part whole as it is and as it would be, then the choice. */
function EditForm({ input, canAnswer, pending, refreshing, answer }: RequestFormProps<EditInput, { allow: boolean }>) {
	const { t } = useMessages(messages);
	const { before, after } = input;
	const parts = (
		[
			["name", ({ title }: Content) => revealed(title)],
			["text", ({ text }: Content) => revealed(text)],
			["repos", ({ sources }: Content) => sources.map(place).join("\n")],
		] as const
	).filter(([, of]) => of(before) !== of(after));
	return (
		<Stack align="stretch" data-ideas-edit-request gap="medium">
			{parts.map(([name, of]) => (
				<Stack align="stretch" data-ideas-change={name} gap="small" key={name}>
					<Heading level={3}>{t(name)}</Heading>
					{[before, after].map((each) => (
						<div key={each === before ? "before" : "after"}>
							<Secondary>{t(each === before ? "before" : "after")}</Secondary>
							<div data-selectable style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
								{of(each) || t("emptied")}
							</div>
						</div>
					))}
				</Stack>
			))}
			<Choice {...{ canAnswer, pending, refreshing, answer }} label={t("allow")} />
		</Stack>
	);
}

/** Why an agent would end ideas, and each one whole, then as what and the choice. */
function DropForm({ input, canAnswer, pending, refreshing, answer }: RequestFormProps<DropInput, { allow: boolean }>) {
	const { t } = useMessages(messages);
	const shown = [input.why, ...input.ideas.flatMap(({ title, text }) => [title, text])];
	return (
		<Stack align="stretch" data-ideas-drop-request gap="medium">
			<Stack align="stretch" gap="small">
				<Heading level={3}>{t("why")}</Heading>
				<div data-ideas-why data-selectable style={READING}>
					{revealed(input.why)}
				</div>
			</Stack>
			{input.ideas.map(({ idea, title, text, sources }) => (
				<Stack align="stretch" data-ideas-dropping={title} gap="small" key={idea}>
					<Heading level={3} style={{ overflowWrap: "anywhere" }}>
						{revealed(title)}
					</Heading>
					<Secondary>{sources.length === 0 ? t("noRepo") : sources.map(place).join(", ")}</Secondary>
					<div data-selectable style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
						{revealed(text)}
					</div>
				</Stack>
			))}
			{shown.every((each) => revealed(each) === each) ? null : <Secondary>{t("escaped")}</Secondary>}
			<Secondary>{t(input.as === "done" ? "endDone" : "endDropped")}</Secondary>
			<Choice {...{ canAnswer, pending, refreshing, answer }} label={t(input.as === "done" ? "markDone" : "drop")} />
		</Stack>
	);
}

/** Yes or no to an agent's request. */
function Choice({
	canAnswer,
	pending,
	refreshing,
	answer,
	label,
}: Pick<RequestFormProps<unknown, { allow: boolean }>, "canAnswer" | "pending" | "refreshing" | "answer"> & {
	readonly label: string;
}) {
	const { t } = useMessages(messages);
	if (!canAnswer && !refreshing) return null;
	return (
		<Stack direction="row" gap="small" wrap="wrap">
			<Button data-ideas-allow disabled={refreshing} onClick={() => answer({ allow: true })} pending={pending}>
				{label}
			</Button>
			<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => answer({ allow: false })}>
				{t("decline")}
			</Button>
		</Stack>
	);
}

/** A light bulb. */
const BULB: PixelGlyph = {
	columns: 5,
	cells: [
		[1, 0, "yellow"],
		[2, 0, "yellow"],
		[3, 0, "yellow"],
		[0, 1, "yellow"],
		[2, 1, "coral"],
		[4, 1, "yellow"],
		[1, 2, "yellow"],
		[2, 2, "coral"],
		[3, 2, "yellow"],
		[2, 3, "blue"],
		[2, 4, "blue"],
	],
};

/** Whether the reader is an owner: `IdeasHome` admits nobody else. */
const useOwner = () => useHeld(IdeasHome, {}, NOTHING).kind === "ready";

function IdeasTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: BULB, path: homePath([], IdeasApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

function RailButton() {
	const { t } = useMessages(messages);
	if (!useOwner()) return null;
	return (
		<Button
			data-ideas-open
			hierarchy="tertiary"
			iconStart={<IdeasIcon />}
			onClick={() => navigate(homePath([], IdeasApp))}
			style={{ justifyContent: "start", width: "100%" }}
		>
			{t("title")}
		</Button>
	);
}

/** A session opens in the coding app: a move alone would stay in this one. */
const IN_CODING = { kind: "app", app: CodingApp } as const;

type Held = ThingViewProps<typeof IdeasKind, typeof READ>["held"];
type Tasks = ThingViewProps<typeof TasksKind, typeof TASKS_READ>["held"];

function IdeasPage({ route }: AppProps<At>) {
	const { t } = useMessages(messages);
	const home = useHeld(IdeasHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const ideas = useThing(IdeasKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof IdeasKind>), READ);
	const tasksHome = useHeld(TasksHome, {}, HOME_READ);
	const tasksId = tasksHome.kind === "ready" ? tasksHome.held.data.thing : "";
	const tasks = useThing(
		TasksKind,
		PI_WORKSPACE,
		tasksId === "" ? undefined : (tasksId as IdOf<typeof TasksKind>),
		TASKS_READ,
	);
	if (ideas.kind !== "ready" || tasks.kind !== "ready") {
		return <NotReady holds={[home, tasksHome, ideas, tasks]} loading={t("loading")} />;
	}
	return <Ideas held={ideas.held} route={route} tasks={tasks.held} />;
}

/** What a person is writing. */
type Draft = {
	readonly title: string;
	readonly text: string;
	readonly picked: readonly string[];
	/** The idea's revision it began from; 0 for a new idea. */
	readonly revision: number;
};
const BLANK: Draft = { title: "", text: "", picked: [], revision: 0 };
const draftOf = ({ title, text, sources, revision }: Idea): Draft => ({ title, text, picked: sources, revision });

/** `"new"`, or the idea shown and whether it is being edited. */
type Shown = "new" | { readonly idea: string; readonly editing: boolean };

function Ideas({ held, tasks, route }: { readonly held: Held; readonly tasks: Tasks; readonly route: ViewRoute<At> }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [shown, setShown] = useState<Shown>("new");
	/** Kept here, not in the sheet: a window that changes its width draws the sheet anew. */
	const [added, setAdded] = useState(BLANK);
	const [edited, setEdited] = useState(BLANK);
	const [syncing, setSyncing] = useState(NO_DRAFT);
	const heading = useRef<HTMLDivElement>(null);
	useSyncNow(held);
	const peer = usePeer(held);
	const { open, ended, chats } = held.data;
	// A claim ends with its session: those that ended since someone last looked go now.
	usePrune(held, true);
	const show = (next: Shown) => {
		setShown(next);
		sheet.open("idea");
	};
	const now = Date.now();
	const old = open.filter((idea) => now - idea.createdAt > OLD_AFTER);
	const recent = open.filter((idea) => now - idea.createdAt <= OLD_AFTER);
	const idea = shown === "new" ? undefined : [...open, ...ended].find((each) => each.idea === shown.idea);
	const rows = (ideas: readonly Idea[]) => (
		<Grouped ideas={ideas} peer={peer} onShow={(each) => show({ idea: each.idea, editing: false })} />
	);
	const at = route.value;
	const before = useRef(at.kind);
	useEffect(() => {
		// Back from a chat: the focus goes to the list's name.
		if (at.kind === "list" && before.current !== "list") heading.current?.focus();
		before.current = at.kind;
	}, [at.kind]);
	const ideaSheet = sheet.isOpen("idea") ? (
		<SheetFrame onClose={sheet.close} title={shown === "new" ? t("add") : revealed(idea?.title ?? "")}>
			{shown === "new" ? (
				<Form
					draft={added}
					held={held}
					key="new"
					onDone={() => {
						setAdded(BLANK);
						if (at.kind === "list") sheet.close();
						else route.go(LIST);
					}}
					onDraft={setAdded}
					tasks={tasks}
				/>
			) : idea === undefined ? (
				<Secondary>{t("gone")}</Secondary>
			) : shown.editing ? (
				<Form
					draft={edited}
					held={held}
					idea={idea}
					key={idea.idea}
					onDone={() => setShown({ idea: idea.idea, editing: false })}
					onDraft={setEdited}
					tasks={tasks}
				/>
			) : (
				<One
					held={held}
					idea={idea}
					into={ended.concat(open).find((each) => each.idea === idea.into)?.title}
					key={idea.idea}
					onGone={() => {
						sheet.close();
						// Its row is gone: the focus goes to the list's name.
						heading.current?.focus();
					}}
					onEdit={() => {
						setEdited(draftOf(idea));
						setShown({ idea: idea.idea, editing: true });
					}}
				/>
			)}
		</SheetFrame>
	) : null;
	if (at.kind !== "list") {
		const session = at.kind === "chat" ? at.session : undefined;
		return (
			<>
				<Chat
					filed={session === undefined ? [] : [...open, ...ended].filter((each) => each.session === session)}
					heading={heading}
					held={held}
					onForm={() => show("new")}
					onIdea={(each) => show({ idea: each.idea, editing: false })}
					onLeave={() => route.go(LIST)}
					// In place of the empty chat: Back goes to the list.
					onStarted={(started) => route.replace({ kind: "chat", session: started })}
					session={session}
					tasks={tasks}
				/>
				{ideaSheet}
			</>
		);
	}
	return (
		<PageColumn>
			<div ref={heading} tabIndex={-1}>
				<TitleRow
					actions={
						<Stack direction="row" gap="small">
							<Button data-ideas-sync hierarchy="tertiary" onClick={() => sheet.open("sync")}>
								{t("sync")}
							</Button>
							<Button data-ideas-add onClick={() => route.go({ kind: "new" })}>
								{t("add")}
							</Button>
						</Stack>
					}
					level={1}
					name={t("title")}
				/>
				<SyncLine held={held} />
			</div>
			{chats.length === 0 ? null : (
				<Stack align="stretch" data-ideas-chats gap="xSmall">
					<Heading level={2}>{t("chats")}</Heading>
					<RowList>
						{chats.map((session) => (
							<ChatRow key={session} onShow={() => route.go({ kind: "chat", session })} session={session} />
						))}
					</RowList>
				</Stack>
			)}
			<Conflicts heading={heading} held={held} />
			<Suggestions heading={heading} held={held} />
			<Questions heading={heading} held={held} />
			{open.length === 0 ? <Secondary>{t("none")}</Secondary> : null}
			{rows(recent)}
			{old.length === 0 ? null : (
				<details>
					<summary>{t("old", old.length)}</summary>
					{rows(old)}
				</details>
			)}
			{ended.length === 0 ? null : (
				<details data-ideas-ended>
					<summary>{t("ended", ended.length)}</summary>
					<RowList>
						{ended.map((each) => (
							<Row
								idea={each}
								key={each.idea}
								peer={peer}
								onShow={() => show({ idea: each.idea, editing: false })}
							/>
						))}
					</RowList>
				</details>
			)}
			{ideaSheet}
			{sheet.isOpen("sync") ? (
				<SheetFrame
					onClose={() => {
						// The token is told once.
						setSyncing((now) => ({ ...now, made: "", would: undefined }));
						sheet.close();
					}}
					title={t("syncTitle")}
				>
					<SyncSettings draft={syncing} held={held} onDraft={setSyncing} />
				</SheetFrame>
			) : null}
		</PageColumn>
	);
}

/** An open chat, by its session's name; nothing once that session was archived or deleted by hand. */
function ChatRow({ session, onShow }: { readonly session: SessionId; readonly onShow: () => void }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session, CHAT_READ);
	if (held.kind === "unavailable" || held.kind === "failed") return null;
	const name = held.kind === "ready" ? held.held.data.info.name : t("add");
	return <ValueRow data={{ "data-ideas-chat-row": session }} label={revealed(name)} onChoose={onShow} />;
}

const day = (at: number, locale: string | undefined) => new Date(at).toLocaleDateString(locale);

/** Ideas under the clone each is for, by path, then those for several and for none; newest first within one. */
function Grouped({
	ideas,
	peer,
	onShow,
}: {
	readonly ideas: readonly Idea[];
	readonly peer: string;
	readonly onShow: (idea: Idea) => void;
}) {
	const { t } = useMessages(messages);
	const groups = new Map<string, Idea[]>();
	const rank = ({ sources }: Idea) => (sources.length === 1 ? 0 : sources.length > 1 ? 1 : 2);
	const sorted = [...ideas].sort(
		(a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.sources[0]!.localeCompare(b.sources[0]!) : 0),
	);
	for (const idea of sorted) {
		const heading = rank(idea) === 0 ? place(idea.sources[0]!) : t(rank(idea) === 1 ? "several" : "noRepo");
		groups.set(heading, [...(groups.get(heading) ?? []), idea]);
	}
	return (
		<Stack align="stretch" gap="large">
			{[...groups].map(([heading, each]) => (
				<Stack align="stretch" data-ideas-group={heading} gap="xSmall" key={heading}>
					<Heading level={2} style={{ overflowWrap: "anywhere" }}>
						{heading}
					</Heading>
					<RowList>
						{each.map((idea) => (
							<Row idea={idea} key={idea.idea} onShow={() => onShow(idea)} peer={peer} />
						))}
					</RowList>
				</Stack>
			))}
		</Stack>
	);
}

function Row({ idea, peer, onShow }: { readonly idea: Idea; readonly peer: string; readonly onShow: () => void }) {
	const { t, locale } = useMessages(messages);
	const on = (away: boolean) => (away ? ` ${t("onPeer", peer)}` : "");
	const who = `${t(idea.session === "" ? "you" : "agent", revealed(idea.by))}${on(idea.away)}`;
	const claim = idea.claim === "" ? "" : ` · ${t("claimed", revealed(idea.claimedBy))}${on(idea.claimAway)}`;
	const state = idea.state === "open" ? claim : ` · ${t(idea.state)}`;
	return (
		<ValueRow
			data={{ "data-ideas-row": idea.title }}
			description={`${who} · ${day(idea.createdAt, locale)}${state}`}
			label={revealed(idea.title)}
			onChoose={onShow}
		/>
	);
}

/** One idea, whole: what a person reads before they start it. */
function One({
	held,
	idea,
	into,
	onEdit,
	onGone,
}: {
	readonly held: Held;
	readonly idea: Idea;
	/** The title of the idea it was merged into. */
	readonly into: string | undefined;
	readonly onEdit: () => void;
	/** It left the list. */
	readonly onGone: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const action = useAction(held);
	/** The revision the person has read: Start sends it, so nothing else can start. */
	const [seen, setSeen] = useState(idea.revision);
	const [armed, setArmed] = useState(false);
	const [starting, setStarting] = useState(false);
	/** Whether the last Start was refused. */
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setArmed(true), ARM_AFTER);
		return () => clearTimeout(timer);
	}, []);
	const changed = idea.revision !== seen;
	const start = async (anyway: boolean) => {
		// The first tap on a changed idea only says that the new one has been read.
		if (changed) return setSeen(idea.revision);
		setStarting(true);
		const result = await action.run((ctx) => manage!.start({ idea: idea.idea, revision: seen, anyway }, ctx));
		setStarting(false);
		setFailed(result.kind !== "done");
		if (result.kind === "done") links.open({ kind: "workspace", workspace: result.value.session }, IN_CODING);
	};
	const drop = async () => {
		const result = await action.run((ctx) => manage!.drop({ idea: idea.idea }, ctx));
		if (result.kind === "done") onGone();
	};
	const markDone = async () => {
		const result = await action.run((ctx) => manage!.markDone({ idea: idea.idea }, ctx));
		// A dropped one stays among the ended, and in the sheet.
		if (result.kind === "done" && idea.state === "open") onGone();
	};
	const restore = () => action.run((ctx) => manage!.restore({ idea: idea.idea }, ctx));
	const release = async () => {
		const result = await action.run((ctx) => manage!.unclaim({ idea: idea.idea }, ctx));
		// Release is gone: its focus goes to Start.
		if (result.kind === "done") setReleased(true);
	};
	const startButton = useRef<HTMLButtonElement>(null);
	const [released, setReleased] = useState(false);
	useEffect(() => {
		if (!released || idea.claim !== "") return;
		startButton.current?.focus();
		setReleased(false);
	}, [released, idea.claim]);
	const prompt = promptOf(idea);
	const shown = revealed(prompt);
	const peer = usePeer(held);
	const where = idea.away ? ` ${t("onPeer", peer)}` : "";
	const who = `${t(idea.session === "" ? "you" : "agent", revealed(idea.by))}${where}`;
	const { side, problem: unsynced } = held.data.sync;
	const cloned = !idea.sources.some(isProject);
	const clash = held.data.conflicts.some((each) => each.idea === idea.idea);
	/** The other machine gave no answer, and the person was told. */
	const alone = failed && unsynced !== "" && side === "other";
	return (
		<Stack align="stretch" data-ideas-one gap="medium">
			<div>
				{idea.sources.length === 0 ? <Secondary>{t("noRepo")}</Secondary> : null}
				{idea.sources.map((source) => (
					<div key={source}>
						<Secondary>{place(source)}</Secondary>
					</div>
				))}
				<Secondary>{`${who} · ${day(idea.createdAt, locale)}`}</Secondary>
				{into === undefined ? null : <Secondary>{`${t("into", revealed(into))}. ${t("mergedHint")}`}</Secondary>}
			</div>
			<Heading level={3}>{t("sent")}</Heading>
			<div data-ideas-prompt data-selectable style={{ ...READING, maxBlockSize: "50vh", overflowY: "auto" }}>
				{shown}
			</div>
			{shown === prompt ? null : <Secondary>{t("escaped")}</Secondary>}
			{changed ? <ErrorLine text={t("changed")} /> : null}
			{idea.claim === "" ? null : <Claim held={held} idea={idea} onRelease={release} pending={action.pending} />}
			{idea.state !== "open" ? null : clash ? (
				<Secondary>{t("chooseFirst")}</Secondary>
			) : cloned ? null : (
				<Secondary>{t("notCloned")}</Secondary>
			)}
			{idea.sources.length > 0 || side === "none" || manage === undefined ? null : (
				<RowList>
					<CheckRow
						checked={idea.ticked}
						data={{ "data-ideas-tick": "" }}
						description={t("tickHint")}
						disabled={action.pending}
						label={t("tick")}
						onChange={(on) => void action.run((ctx) => manage.tick({ idea: idea.idea, on }, ctx))}
					/>
				</RowList>
			)}
			{manage === undefined ? null : idea.state === "open" ? (
				<Stack direction="row" gap="small" wrap="wrap">
					{idea.claim === "" && cloned && !clash ? (
						<Button
							data-ideas-start
							disabled={!armed}
							onClick={() => start(false)}
							pending={action.pending}
							ref={startButton}
						>
							{t("start")}
						</Button>
					) : null}
					{idea.claim === "" && cloned && !clash && alone ? (
						<Button
							data-ideas-start-anyway
							disabled={action.pending}
							hierarchy="secondary"
							onClick={() => start(true)}
						>
							{t("startAnyway")}
						</Button>
					) : null}
					<Button data-ideas-edit disabled={action.pending} hierarchy="secondary" onClick={onEdit}>
						{t("edit")}
					</Button>
					<Button data-ideas-done disabled={!armed || action.pending} hierarchy="tertiary" onClick={markDone}>
						{t("markDone")}
					</Button>
					<Button data-ideas-drop disabled={!armed || action.pending} hierarchy="tertiary" onClick={drop}>
						{t("drop")}
					</Button>
				</Stack>
			) : (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-ideas-restore onClick={restore} pending={action.pending}>
						{t("restore")}
					</Button>
					{idea.state === "dropped" ? (
						<Button data-ideas-done disabled={action.pending} hierarchy="tertiary" onClick={markDone}>
							{t("markDone")}
						</Button>
					) : null}
					{idea.task === "" || idea.taskAway ? null : (
						<Button
							hierarchy="tertiary"
							onClick={() => links.open({ kind: "workspace", workspace: idea.task as never }, IN_CODING)}
						>
							{t("open")}
						</Button>
					)}
				</Stack>
			)}
			<LoadingStatus label={starting ? t("starting") : undefined} />
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Releases the claims of sessions that are gone, each time `due` turns true. */
function usePrune(held: Held, due: boolean) {
	const pruning = useAction(held);
	const prune = useEffectEvent(() => {
		const { manage } = held.can;
		if (manage !== undefined) void pruning.run((ctx) => manage.prune({}, ctx));
	});
	useEffect(() => {
		if (due) prune();
	}, [due]);
}

/** The session that works on an idea, and the ways to it and out of the claim. */
function Claim({
	held,
	idea,
	onRelease,
	pending,
}: {
	readonly held: Held;
	readonly idea: Idea;
	readonly onRelease: () => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const session = idea.claim as SessionId;
	const claimant = useWorkspace(session, CHAT_READ);
	// An archived or removed session can't be read; the server says whether that is why.
	const unread = claimant.kind === "unavailable" || claimant.kind === "failed";
	const peer = usePeer(held);
	usePrune(held, unread && !idea.claimAway);
	return (
		<Stack align="stretch" data-ideas-claim gap="small">
			<Secondary>
				{`${t("claimed", revealed(idea.claimedBy))}${idea.claimAway ? ` ${t("onPeer", peer)}` : ""}`}
			</Secondary>
			<Secondary>{t("claimedHint")}</Secondary>
			<Stack direction="row" gap="small" wrap="wrap">
				{unread || idea.claimAway ? null : (
					<Button
						data-ideas-open-claim
						hierarchy="secondary"
						onClick={() => links.open({ kind: "workspace", workspace: session }, IN_CODING)}
					>
						{t("openClaim")}
					</Button>
				)}
				{held.can.manage === undefined ? null : (
					<Button data-ideas-release disabled={pending} hierarchy="tertiary" onClick={onRelease}>
						{t("release")}
					</Button>
				)}
			</Stack>
		</Stack>
	);
}

/** A new idea, or a change to `idea` as it was when the form opened. */
function Form({
	held,
	tasks,
	idea,
	draft: { title, text, picked, revision },
	onDraft,
	onDone,
}: {
	readonly held: Held;
	readonly tasks: Tasks;
	readonly idea?: Idea;
	readonly draft: Draft;
	readonly onDraft: (draft: Draft) => void;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const finding = useAction(tasks);
	const saving = useAction(held);
	const type = (change: Partial<Draft>) => onDraft({ title, text, picked, revision, ...change });
	const [found, setFound] = useState<readonly FoundRepo[]>();
	const look = useEffectEvent(async () => {
		const repos = tasks.can.manage;
		if (repos === undefined) return;
		const result = await finding.run((ctx) => repos.repos({}, ctx));
		if (result.kind === "done") setFound(result.value);
	});
	useEffect(() => {
		void look();
	}, []);
	if (manage === undefined) return null;
	const save = async () => {
		const draft = { title: title.trim(), text, sources: [...picked] };
		const result = await saving.run(async (ctx) => {
			if (idea === undefined) await manage.add(draft, ctx);
			else await manage.edit({ idea: idea.idea, revision, ...draft }, ctx);
		});
		if (result.kind === "done") onDone();
	};
	// A clone that has moved stays listed, so that it can be unticked.
	const all = found && [
		...found,
		...picked
			.filter((path) => !found.some((repo) => repo.path === path))
			.map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), path })),
	];
	const why = title === "" || text === "" ? undefined : problem(title.trim(), trimmed(text));
	return (
		<Stack align="stretch" data-ideas-form gap="medium">
			<Field.Root>
				<Field.Label>{t("name")}</Field.Label>
				<Input
					data-ideas-title
					maxLength={TITLE_MAX}
					onValueChange={(value: string) => type({ title: value })}
					value={title}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("text")}</Field.Label>
				<TextArea
					data-ideas-text
					maxLength={TEXT_MAX}
					onValueChange={(value: string) => type({ text: value })}
					placeholder={t("textHint")}
					rows={8}
					value={text}
				/>
			</Field.Root>
			<ClonePicker
				clearLabel={t("clearFilter")}
				clones={all}
				error={finding.error}
				filterLabel={t("filter")}
				label={t("repos")}
				loading={t("looking")}
				mark="data-ideas-repo"
				none={t("noRepos")}
				onChange={(next) => type({ picked: next })}
				picked={picked}
			/>
			<ErrorLine text={why ?? saving.error} />
			<Stack direction="row" gap="small" wrap="wrap">
				<Button
					data-ideas-save
					disabled={title.trim() === "" || trimmed(text) === "" || why !== undefined}
					onClick={save}
					pending={saving.pending}
				>
					{t("save")}
				</Button>
				<Button disabled={saving.pending} hierarchy="tertiary" onClick={onDone}>
					{t("cancel")}
				</Button>
			</Stack>
		</Stack>
	);
}
