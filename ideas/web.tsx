// The Ideas page: the open ideas by clone, one read in full in a sheet, and the person's own changes to them. A tile on
// Home and a button in the coding app's sidebar lead to it.

import { Button, Input, Text, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	appView,
	BuildIcon,
	CheckRow,
	ErrorLine,
	homePath,
	navigate,
	SheetFrame,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { type CSSProperties, useEffect, useEffectEvent, useId, useLayoutEffect, useState } from "react";
import { type FoundRepo, TasksHome, TasksKind } from "../tasks/contract.ts";
import { type Idea, IdeasApp, IdeasHome, IdeasKind, TEXT_MAX, TITLE_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { problem, promptOf, revealed, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";

const READ = ["open", "ended"] as const;
const TASKS_READ = [] as const;
const HOME_READ = ["thing"] as const;
const NOTHING = [] as const;

/** Older ideas are folded away. */
const OLD_AFTER = 60 * 24 * 60 * 60 * 1000;
/** How long an opened idea's buttons wait, so that a double tap on the list can't start or drop it unread. */
const ARM_AFTER = 500;

export default defineFacet((_host, self) => {
	thingPage(self, IdeasKind, {
		title: messages.message("title"),
		icon: BuildIcon,
		views: [],
		configuration: true,
	});
	appView(self, { id: IdeasApp, title: messages.message("title"), icon: BuildIcon, component: IdeasPage });
	homePart(self, { slot: "tile", part: ideasPlugin.id("tile"), component: IdeasTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: ideasPlugin.id("rail"), order: 4, component: RailButton },
	]);
	self.contribute(Translations, messages.translations);
});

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
			onClick={() => navigate(homePath([], IdeasApp))}
			style={{ justifyContent: "start", width: "100%" }}
		>
			{t("title")}
		</Button>
	);
}

const COLUMN: CSSProperties = { display: "flex", flexDirection: "column", gap: "0.75rem" };
const ROW: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" };
const PROSE: CSSProperties = { overflowWrap: "anywhere", whiteSpace: "pre-wrap" };

/** A session opens in the coding app: a move alone would stay in this one. */
const IN_CODING = { kind: "app", app: CodingApp } as const;

type Held = ThingViewProps<typeof IdeasKind, typeof READ>["held"];
type Tasks = ThingViewProps<typeof TasksKind, typeof TASKS_READ>["held"];

function IdeasPage() {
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
		const error =
			ideas.kind === "failed"
				? ideas.error
				: tasks.kind === "failed"
					? tasks.error
					: home.kind === "failed"
						? home.error
						: undefined;
		return <ErrorLine text={error} />;
	}
	return <Ideas held={ideas.held} tasks={tasks.held} />;
}

/** `"new"`, or the idea shown and whether it is being edited. */
type Shown = "new" | { readonly idea: string; readonly editing: boolean };

function Ideas({ held, tasks }: { readonly held: Held; readonly tasks: Tasks }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [shown, setShown] = useState<Shown>("new");
	const { open, ended } = held.data;
	const show = (next: Shown) => {
		setShown(next);
		sheet.open("idea");
	};
	const now = Date.now();
	const old = open.filter((idea) => now - idea.createdAt > OLD_AFTER);
	const recent = open.filter((idea) => now - idea.createdAt <= OLD_AFTER);
	const idea = shown === "new" ? undefined : [...open, ...ended].find((each) => each.idea === shown.idea);
	const rows = (ideas: readonly Idea[]) => (
		<Grouped ideas={ideas} onShow={(each) => show({ idea: each.idea, editing: false })} />
	);
	return (
		<div style={{ height: "100%", overflowY: "auto" }}>
			<div style={{ ...COLUMN, gap: "1.5rem", maxWidth: "42rem", margin: "0 auto", padding: "1rem" }}>
				<div style={{ ...ROW, justifyContent: "space-between" }}>
					<h2>{t("title")}</h2>
					<Button data-ideas-add onClick={() => show("new")}>
						{t("add")}
					</Button>
				</div>
				{open.length === 0 ? <Text>{t("none")}</Text> : null}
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
						<div style={{ ...COLUMN, paddingBlock: "0.75rem" }}>
							{ended.map((each) => (
								<Row idea={each} key={each.idea} onShow={() => show({ idea: each.idea, editing: false })} />
							))}
						</div>
					</details>
				)}
			</div>
			{sheet.isOpen("idea") ? (
				<SheetFrame onClose={sheet.close} title={shown === "new" ? t("add") : revealed(idea?.title ?? "")}>
					{shown === "new" ? (
						<Form held={held} key="new" onDone={sheet.close} tasks={tasks} />
					) : idea === undefined ? (
						<Text>{t("gone")}</Text>
					) : shown.editing ? (
						<Form
							held={held}
							idea={idea}
							key={idea.idea}
							onDone={() => setShown({ idea: idea.idea, editing: false })}
							tasks={tasks}
						/>
					) : (
						<One
							held={held}
							idea={idea}
							key={idea.idea}
							onClose={sheet.close}
							onEdit={() => setShown({ idea: idea.idea, editing: true })}
						/>
					)}
				</SheetFrame>
			) : null}
		</div>
	);
}

const day = (at: number, locale: string | undefined) => new Date(at).toLocaleDateString(locale);

/** A clone's path, the home folder as `~`. */
const place = (source: string) => revealed(source.replace(/^\/(?:home|Users)\/[^/]+/, "~"));

/** Ideas under the clone each is for, by path, then those for several and for none; newest first within one. */
function Grouped({ ideas, onShow }: { readonly ideas: readonly Idea[]; readonly onShow: (idea: Idea) => void }) {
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
		<div style={{ ...COLUMN, gap: "1.5rem" }}>
			{[...groups].map(([heading, each]) => (
				<section data-ideas-group={heading} key={heading} style={COLUMN}>
					<h3 style={{ overflowWrap: "anywhere" }}>{heading}</h3>
					{each.map((idea) => (
						<Row idea={idea} key={idea.idea} onShow={() => onShow(idea)} />
					))}
				</section>
			))}
		</div>
	);
}

function Row({ idea, onShow }: { readonly idea: Idea; readonly onShow: () => void }) {
	const { t, locale } = useMessages(messages);
	const who = t(idea.session === "" ? "you" : "agent", revealed(idea.by));
	const state = idea.state === "open" ? "" : ` · ${t(idea.state)}`;
	return (
		<Button
			data-ideas-row={idea.title}
			hierarchy="secondary"
			onClick={onShow}
			style={{ height: "auto", justifyContent: "start", textAlign: "start", paddingBlock: "0.5rem" }}
		>
			<span style={{ display: "flex", flexDirection: "column", overflowWrap: "anywhere", whiteSpace: "normal" }}>
				<span>{revealed(idea.title)}</span>
				<Text>{`${who} · ${day(idea.createdAt, locale)}${state}`}</Text>
			</span>
		</Button>
	);
}

/** One idea, whole: what a person reads before they start it. */
function One({
	held,
	idea,
	onEdit,
	onClose,
}: {
	readonly held: Held;
	readonly idea: Idea;
	readonly onEdit: () => void;
	readonly onClose: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const action = useAction(held);
	/** The revision the person has read: Start sends it, so nothing else can start. */
	const [seen, setSeen] = useState(idea.revision);
	const [armed, setArmed] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setArmed(true), ARM_AFTER);
		return () => clearTimeout(timer);
	}, []);
	const changed = idea.revision !== seen;
	const start = async () => {
		// The first tap on a changed idea only says that the new one has been read.
		if (changed) return setSeen(idea.revision);
		const result = await action.run((ctx) => manage!.start({ idea: idea.idea, revision: seen }, ctx));
		if (result.kind === "done") links.open({ kind: "workspace", workspace: result.value.session }, IN_CODING);
	};
	const drop = async () => {
		const result = await action.run((ctx) => manage!.drop({ idea: idea.idea }, ctx));
		if (result.kind === "done") onClose();
	};
	const restore = () => action.run((ctx) => manage!.restore({ idea: idea.idea }, ctx));
	const prompt = promptOf(idea);
	const shown = revealed(prompt);
	const who = t(idea.session === "" ? "you" : "agent", revealed(idea.by));
	return (
		<div data-ideas-one style={COLUMN}>
			<div>
				{idea.sources.length === 0 ? <Text>{t("noRepo")}</Text> : null}
				{idea.sources.map((source) => (
					<div key={source} style={{ overflowWrap: "anywhere" }}>
						<Text>{place(source)}</Text>
					</div>
				))}
				<Text>{`${who} · ${day(idea.createdAt, locale)}`}</Text>
			</div>
			<strong>{t("sent")}</strong>
			<div data-ideas-prompt style={{ ...PROSE, maxHeight: "50vh", overflowY: "auto" }}>
				{shown}
			</div>
			{shown === prompt ? null : <Text>{t("escaped")}</Text>}
			{changed ? <ErrorLine text={t("changed")} /> : null}
			{manage === undefined ? null : idea.state === "open" ? (
				<div style={ROW}>
					<Button data-ideas-start disabled={!armed} onClick={start} pending={action.pending}>
						{t("start")}
					</Button>
					<Button data-ideas-edit disabled={action.pending} hierarchy="secondary" onClick={onEdit}>
						{t("edit")}
					</Button>
					<Button data-ideas-drop disabled={!armed || action.pending} hierarchy="tertiary" onClick={drop}>
						{t("drop")}
					</Button>
				</div>
			) : (
				<div style={ROW}>
					<Button data-ideas-restore onClick={restore} pending={action.pending}>
						{t("restore")}
					</Button>
					{idea.task === "" ? null : (
						<Button
							hierarchy="tertiary"
							onClick={() => links.open({ kind: "workspace", workspace: idea.task as never }, IN_CODING)}
						>
							{t("open")}
						</Button>
					)}
				</div>
			)}
			{action.pending ? <Text>{t("starting")}</Text> : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** More clones than this show a field to filter them. */
const FILTER_FROM = 8;

/** A new idea, or a change to `idea` as it was when the form opened. */
function Form({
	held,
	tasks,
	idea,
	onDone,
}: {
	readonly held: Held;
	readonly tasks: Tasks;
	readonly idea?: Idea;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const finding = useAction(tasks);
	const saving = useAction(held);
	const [revision] = useState(idea?.revision ?? 0);
	const [title, setTitle] = useState(idea?.title ?? "");
	const [text, setText] = useState(idea?.text ?? "");
	const [picked, setPicked] = useState<readonly string[]>(idea?.sources ?? []);
	const [found, setFound] = useState<readonly FoundRepo[]>([]);
	const [filter, setFilter] = useState("");
	const titleId = useId();
	const textId = useId();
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
	const all = [
		...found,
		...picked
			.filter((path) => !found.some((repo) => repo.path === path))
			.map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), path })),
	];
	const wanted = filter.toLowerCase();
	const listed = all.filter(({ path }) => picked.includes(path) || path.toLowerCase().includes(wanted));
	const why = title === "" || text === "" ? undefined : problem(title.trim(), trimmed(text));
	return (
		<div data-ideas-form style={COLUMN}>
			<label htmlFor={titleId}>{t("name")}</label>
			<Input
				data-ideas-title
				id={titleId}
				maxLength={TITLE_MAX}
				onValueChange={(value: string) => setTitle(value)}
				value={title}
			/>
			<label htmlFor={textId}>{t("text")}</label>
			<TextArea
				data-ideas-text
				id={textId}
				maxLength={TEXT_MAX}
				onValueChange={(value: string) => setText(value)}
				placeholder={t("textHint")}
				rows={8}
				value={text}
			/>
			<strong>{t("repos")}</strong>
			{all.length > FILTER_FROM ? (
				<Input
					aria-label={t("filter")}
					onValueChange={(value: string) => setFilter(value)}
					placeholder={t("filter")}
					value={filter}
				/>
			) : null}
			<div style={{ maxHeight: "14rem", overflowY: "auto" }}>
				{listed.map((repo) => (
					<CheckRow
						checked={picked.includes(repo.path)}
						data={{ "data-ideas-repo": repo.name }}
						description={repo.path}
						key={repo.path}
						label={repo.name}
						onChange={(on) =>
							setPicked((now) => (on ? [...now, repo.path] : now.filter((path) => path !== repo.path)))
						}
					/>
				))}
			</div>
			<ErrorLine text={why ?? finding.error ?? saving.error} />
			<div style={ROW}>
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
			</div>
		</div>
	);
}
