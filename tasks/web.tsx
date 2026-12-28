// The Tasks page: start a task, open or finish one, and where to look for repositories. A tile on Home and a button in
// the coding app's sidebar lead to it.

import { Button, Field, Fieldset, Heading, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	appView,
	ErrorLine,
	homePath,
	navigate,
	type RequestFormProps,
	requestForm,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useRegistry,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { firstOffered, ModelPicker, shownChoice, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ClonePicker, LoadingStatus, NotReady, PageColumn, READING, Secondary } from "../shared/page.tsx";
import {
	AddRequest,
	blocks,
	type FinishReport,
	FinishRequest,
	type FoundRepo,
	leftBy,
	type StartInput,
	StartRequest,
	StartWorkersRequest,
	type Task,
	TasksApp,
	TasksHome,
	TasksKind,
	UNSEEN_MAX,
	type WorkerInput,
} from "./contract.ts";
import { TaskParts } from "./contract.web.ts";
import { TasksIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";
import { STATES, type TaskState, TaskStateLabel, useTaskStates } from "./status.tsx";

const READ = ["tasks", "settings"] as const;
const HOME_READ = ["thing"] as const;
const NOTHING = [] as const;

export default defineFacet((host, self) => {
	host.serve(TaskParts, { compose: (table) => table.flatMap(({ value }) => value) });
	thingPage(self, TasksKind, {
		title: messages.message("title"),
		icon: TasksIcon,
		views: [],
		configuration: true,
	});
	appView(self, { id: TasksApp, title: messages.message("title"), icon: TasksIcon, component: TasksPage });
	homePart(self, { slot: "tile", part: tasksPlugin.id("tile"), component: TasksTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: tasksPlugin.id("rail"), order: 3, component: RailButton },
	]);
	requestForm(self, AddRequest);
	requestForm(self, StartRequest, StartForm);
	requestForm(self, StartWorkersRequest, WorkersForm);
	requestForm(self, FinishRequest, FinishForm);
	self.contribute(Translations, messages.translations);
});

/** All of what the new agent would get, then the choice. */
function StartForm({
	input,
	workspace,
	canAnswer,
	pending,
	refreshing,
	answer,
}: RequestFormProps<StartInput, { allow: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-tasks-start-request gap="medium">
			<div>
				<strong>{input.name}</strong>
				{input.sources.map((source) => (
					<div key={source}>
						<Secondary>{source}</Secondary>
					</div>
				))}
				<Model at={workspace} choice={input.model} />
			</div>
			<div data-selectable style={{ ...READING, maxBlockSize: "24rem", overflowY: "auto" }}>
				{input.prompt}
			</div>
			{canAnswer || refreshing ? (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-tasks-allow disabled={refreshing} onClick={() => answer({ allow: true })} pending={pending}>
						{t("allow")}
					</Button>
					<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => answer({ allow: false })}>
						{t("decline")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

/** Every worker proposed, its whole prompt shown, then one choice for all of them. */
function WorkersForm({
	input,
	workspace,
	canAnswer,
	pending,
	refreshing,
	answer,
}: RequestFormProps<{ why: string; workers: WorkerInput[] }, { allow: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-tasks-workers-request gap="large">
			{input.workers.map((worker, index) => (
				// Two may have one name: the second then fails to start.
				// biome-ignore lint/suspicious/noArrayIndexKey: a request's list never changes.
				<Stack align="stretch" data-tasks-worker={worker.name} gap="small" key={index}>
					<div>
						<strong>{worker.name}</strong>
						{worker.sources.map((source) => (
							<div key={source}>
								<Secondary>{source}</Secondary>
							</div>
						))}
						{worker.from === "coordinator" ? <Secondary>{t("workerFrom")}</Secondary> : null}
						<Model at={workspace} choice={worker.model} />
					</div>
					<div data-selectable style={READING}>
						{worker.prompt}
					</div>
				</Stack>
			))}
			{canAnswer || refreshing ? (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-tasks-allow disabled={refreshing} onClick={() => answer({ allow: true })} pending={pending}>
						{t("allowWorkers", input.workers.length)}
					</Button>
					<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => answer({ allow: false })}>
						{t("decline")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

/** The model a proposed task would run on. */
function Model({ choice, at }: { readonly choice: ModelChoice | undefined; readonly at: WorkspaceId }) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(at, "own");
	const shown =
		choice === undefined ? undefined : shownChoice(offered.kind === "ready" ? offered.rows : undefined, choice);
	return (
		<div data-tasks-model>
			<Secondary>{shown === undefined ? t("usualModel") : t("namedModel", shown.name, shown.thinking)}</Secondary>
		</div>
	);
}

/** What finishing leaves behind, as it was when the agent asked: finishing refuses anything since. */
function FinishForm({
	input,
	canAnswer,
	pending,
	refreshing,
	answer,
}: RequestFormProps<{ report: FinishReport }, { allow: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<Left
			canAnswer={canAnswer || refreshing}
			later={t("keepGoing")}
			onCancel={() => answer({ allow: false })}
			onFinish={() => answer({ allow: true })}
			pending={pending || refreshing}
			report={input.report}
		/>
	);
}

/** One line that becomes three. */
const BRANCHES: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 2, "coral"],
		[1, 2, "coral"],
		[2, 1, "yellow"],
		[2, 2, "yellow"],
		[2, 3, "yellow"],
		[3, 0, "blue"],
		[3, 2, "blue"],
		[3, 4, "blue"],
		[4, 0, "blue"],
		[4, 2, "blue"],
		[4, 4, "blue"],
	],
};

/** Whether the reader is an owner: `TasksHome` admits nobody else. */
const useOwner = () => useHeld(TasksHome, {}, NOTHING).kind === "ready";

function TasksTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: BRANCHES, path: homePath([], TasksApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

function RailButton() {
	const { t } = useMessages(messages);
	if (!useOwner()) return null;
	return (
		<Button
			data-tasks-open
			iconStart={<TasksIcon />}
			onClick={() => navigate(homePath([], TasksApp))}
			style={{ justifyContent: "start", width: "100%" }}
			hierarchy="tertiary"
		>
			{t("newTask")}
		</Button>
	);
}

/** A session opens in the coding app: a move alone would stay in this one. */
const IN_CODING = { kind: "app", app: CodingApp } as const;

/** Workers stand in from their coordinator. */
const WORKERS: CSSProperties = { paddingInlineStart: "var(--semantic-dimension-space-padding-x-large)" };

type HeldTasks = ThingViewProps<typeof TasksKind, typeof READ>["held"];

function TasksPage() {
	const { t } = useMessages(messages);
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), READ);
	if (tasks.kind !== "ready") return <NotReady holds={[home, tasks]} loading={t("loading")} />;
	const { held } = tasks;
	return (
		<PageColumn>
			<Current held={held} />
			<NewTask held={held} />
			<SettingsForm held={held} />
		</PageColumn>
	);
}

function Labelled({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			{children}
		</Field.Root>
	);
}

function NewTask({ held }: { readonly held: HeldTasks }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const finding = useAction(held);
	const starting = useAction(held);
	const [found, setFound] = useState<readonly FoundRepo[]>();
	const [picked, setPicked] = useState<readonly string[]>([]);
	const [name, setName] = useState("");
	const [prompt, setPrompt] = useState("");
	const [place, setPlace] = useState<WorkspaceId>();
	const [model, setModel] = useState<ModelChoice>();
	const offered = useSessionModels(place, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	// The picker waits and says it has none by itself: a failure it can't tell.
	const noModels =
		offered.kind === "failed" ? offered.error : offered.kind === "unavailable" ? offered.why : undefined;
	const nearest = useNearestDefaults(place ?? PI_WORKSPACE);
	// Untouched: what a new task would run on, its place's Session defaults' model, else the first one offered.
	const usual = nearest.kind === "ready" ? (nearest.defaults?.model ?? firstOffered(models)) : undefined;
	const shownModel = model ?? usual ?? null;
	const look = useEffectEvent(async () => {
		if (manage === undefined) return;
		const where = await finding.run((ctx) => manage.place({}, ctx));
		// Left to show its failure: the next call would clear it.
		if (where.kind !== "done") return;
		setPlace(where.value);
		const result = await finding.run((ctx) => manage.repos({}, ctx));
		if (result.kind === "done") setFound(result.value);
	});
	useEffect(() => {
		void look();
	}, []);
	if (manage === undefined) return null;
	const start = async () => {
		const chosen = shownModel === null ? {} : { model: shownModel };
		const result = await starting.run((ctx) => manage.create({ name, prompt, sources: [...picked], ...chosen }, ctx));
		if (result.kind === "done") links.open({ kind: "workspace", workspace: result.value.session }, IN_CODING);
	};
	return (
		<Stack align="stretch" gap="medium">
			<Heading level={2}>{t("newTask")}</Heading>
			<Labelled label={t("name")}>
				<Input data-tasks-name onValueChange={(value: string) => setName(value)} value={name} />
			</Labelled>
			<Labelled label={t("prompt")}>
				<TextArea data-tasks-prompt onValueChange={(value: string) => setPrompt(value)} rows={5} value={prompt} />
			</Labelled>
			<Fieldset.Root data-tasks-model-picker>
				<Fieldset.Legend>{t("model")}</Fieldset.Legend>
				{noModels === undefined ? (
					<ModelPicker models={models} onChange={setModel} value={shownModel} />
				) : (
					<ErrorLine text={noModels} />
				)}
			</Fieldset.Root>
			<ClonePicker
				clearLabel={t("clearFilter")}
				clones={found}
				error={finding.error}
				filterLabel={t("filter")}
				label={t("repos")}
				loading={t("looking")}
				mark="data-tasks-repo"
				none={t("noRepos")}
				onChange={setPicked}
				picked={picked}
			/>
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Button
					data-tasks-start
					disabled={name.trim() === "" || picked.length === 0}
					onClick={start}
					pending={starting.pending}
				>
					{t("start")}
				</Button>
				<LoadingStatus label={starting.pending ? t("starting") : undefined} />
			</Stack>
			<ErrorLine text={starting.error} />
		</Stack>
	);
}

function Current({ held }: { readonly held: HeldTasks }) {
	const { t } = useMessages(messages);
	const { tasks } = held.data;
	const heading = useRef<HTMLHeadingElement>(null);
	const { states, error } = useTaskStates(tasks.map((task) => task.session));
	const workersOf = (of: Task) => tasks.filter((task) => task.coordinator === of.session);
	const rank = (task: Task) => STATES.indexOf(states.get(task.session) ?? "idle");
	// A coordinator counts as the most urgent of itself and its workers.
	const groupRank = (task: Task) => Math.min(...[task, ...workersOf(task)].map(rank));
	// A worker whose coordinator is gone stands on its own.
	const top = tasks.filter((task) => !tasks.some((each) => each.session === task.coordinator));
	const row = (task: Task) => (
		<TaskRow
			heading={heading}
			held={held}
			key={task.session}
			state={states.get(task.session) ?? "idle"}
			task={task}
			workers={workersOf(task).length}
		/>
	);
	return (
		<Stack align="stretch" gap="medium">
			<Heading level={2} ref={heading} tabIndex={-1}>
				{t("current")}
			</Heading>
			{tasks.length === 0 ? <Secondary>{t("none")}</Secondary> : null}
			<ErrorLine text={error === undefined ? undefined : t("inboxFailed", error)} />
			{[...top]
				.sort((a, b) => groupRank(a) - groupRank(b))
				.map((task) => (
					<Stack align="stretch" gap="small" key={task.session}>
						{row(task)}
						{workersOf(task).length === 0 ? null : (
							<Stack align="stretch" gap="small" style={WORKERS}>
								{workersOf(task)
									.sort((a, b) => rank(a) - rank(b))
									.map(row)}
							</Stack>
						)}
					</Stack>
				))}
		</Stack>
	);
}

function TaskRow({
	held,
	task,
	state,
	workers,
	heading,
}: {
	readonly held: HeldTasks;
	readonly task: Task;
	readonly state: TaskState;
	/** How many it has: it can't be finished while it has any. */
	readonly workers: number;
	/** Where the focus goes once this row is gone. */
	readonly heading: RefObject<HTMLHeadingElement | null>;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const checking = useAction(held);
	const finishing = useAction(held);
	const parts = useRegistry(TaskParts);
	const [report, setReport] = useState<FinishReport>();
	const opener = useRef<HTMLButtonElement>(null);
	const { session } = task;
	const check = async () => {
		const result = await checking.run((ctx) => manage!.report({ session }, ctx));
		if (result.kind === "done") setReport(result.value);
	};
	const finish = async (accepted: string[]) => {
		const result = await finishing.run((ctx) => manage!.finish({ session, accepted }, ctx));
		if (result.kind === "done") heading.current?.focus();
		// Something changed since the report: show what is there now.
		if (result.kind === "failed") await check();
	};
	const cancel = () => {
		setReport(undefined);
		opener.current?.focus();
	};
	return (
		<Stack align="stretch" data-tasks-task={task.slug} gap="small">
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<div style={{ flex: "1 1 12rem" }}>
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<span style={{ overflowWrap: "anywhere" }}>{task.name}</span>
						<TaskStateLabel state={state} />
					</Stack>
					<Secondary>{task.repos.map((repo) => repo.name).join(", ")}</Secondary>
				</div>
				<Button
					aria-label={t("openTask", task.name)}
					hierarchy="tertiary"
					onClick={() => links.open({ kind: "workspace", workspace: session }, IN_CODING)}
				>
					{t("open")}
				</Button>
				{manage === undefined ? null : (
					<Button
						aria-expanded={report !== undefined}
						aria-label={t("finishTask", task.name)}
						data-tasks-check
						disabled={workers > 0}
						hierarchy="tertiary"
						onClick={check}
						pending={checking.pending}
						ref={opener}
					>
						{t("finish")}
					</Button>
				)}
			</Stack>
			{(task.unseen ?? 0) >= UNSEEN_MAX ? <Secondary>{t("paused")}</Secondary> : null}
			{workers > 0 ? <Secondary>{t("workersFirst")}</Secondary> : null}
			{parts?.map(({ part, component: Part }) => (
				<Part key={part} session={session} />
			))}
			<LoadingStatus label={checking.pending ? t("checking") : undefined} />
			{report === undefined ? null : (
				<Left onCancel={cancel} onFinish={finish} pending={finishing.pending} report={report} />
			)}
			<ErrorLine text={checking.error ?? finishing.error} />
		</Stack>
	);
}

/** What finishing leaves behind, and the choice: the review of what is lost stands in for a confirmation. */
function Left({
	report,
	canAnswer = true,
	later,
	pending,
	onFinish,
	onCancel,
}: {
	readonly report: FinishReport;
	/** Left out: the choice shows. */
	readonly canAnswer?: boolean;
	/** The other choice's words; left out: Cancel. */
	readonly later?: string;
	readonly pending: boolean;
	readonly onFinish: (accepted: string[]) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const left = leftBy(report);
	const clean = !blocks(report);
	const deleted =
		report.others.length > 0 ||
		report.repos.some((repo) => repo.untracked?.length || repo.ignored?.length || repo.nested?.length);
	return (
		<Stack align="stretch" data-tasks-report gap="medium">
			<div>{t(clean ? "safe" : "unsafe")}</div>
			{report.repos.map(({ name, state, details }) =>
				state === "clean" || details.length === 0 ? null : (
					<Details key={name} lines={details} title={t(state === "untracked" ? "unpushed" : state, name)} />
				),
			)}
			{deleted ? <strong>{t("deleted")}</strong> : null}
			{report.repos.map(({ name, untracked = [], ignored = [], nested = [] }) => (
				<Fragment key={name}>
					{nested.length === 0 ? null : <Details lines={nested} title={t("nested", name)} />}
					{untracked.length === 0 ? null : <Details lines={untracked} title={t("untracked", name)} />}
					{ignored.length === 0 ? null : <Details lines={ignored} title={t("ignored", name)} />}
				</Fragment>
			))}
			{report.others.length === 0 ? null : <Details lines={report.others} title={t("others")} />}
			{canAnswer ? (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button
						data-tasks-finish
						hierarchy="secondary"
						onClick={() => onFinish(left)}
						pending={pending}
						semantic={clean ? "neutral" : "negative"}
					>
						{t(clean ? "finishNow" : "discard")}
					</Button>
					<Button disabled={pending} hierarchy="tertiary" onClick={onCancel}>
						{later ?? t("cancel")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

function Details({ title, lines }: { readonly title: string; readonly lines: readonly string[] }) {
	return (
		<div data-selectable>
			<div>{title}</div>
			<ul
				style={{ overflowWrap: "anywhere", paddingInlineStart: "var(--semantic-dimension-space-padding-x-large)" }}
			>
				{lines.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ul>
		</div>
	);
}

type Draft = { readonly roots: string; readonly folder: string; readonly bookmark: string };

function SettingsForm({ held }: { readonly held: HeldTasks }) {
	const { t } = useMessages(messages);
	const { settings } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const saved: Draft = { ...settings, roots: settings.roots.join(", ") };
	const now = JSON.stringify(settings);
	/** What the person typed, and the settings they typed it over; none: the fields follow what is saved. */
	const [edit, setEdit] = useState<{ readonly draft: Draft; readonly over: string }>();
	if (manage === undefined) return null;
	const { roots, folder, bookmark } = edit?.draft ?? saved;
	const type = (change: Partial<Draft>) =>
		setEdit({ draft: { roots, folder, bookmark, ...change }, over: edit?.over ?? now });
	const changed = edit !== undefined && edit.over !== now;
	const save = async () => {
		// Saved elsewhere meanwhile: the first press only says that the person has seen it.
		if (changed) return setEdit({ ...edit, over: now });
		const next = {
			roots: roots.split(",").flatMap((root) => (root.trim() === "" ? [] : [root.trim()])),
			folder: folder.trim(),
			bookmark: bookmark.trim(),
		};
		const result = await action.run((ctx) => manage.configure(next, ctx));
		if (result.kind === "done") setEdit(undefined);
	};
	return (
		<details>
			<summary>{t("settings")}</summary>
			<Stack align="stretch" gap="medium" style={{ paddingBlock: "var(--semantic-dimension-space-padding-medium)" }}>
				<Labelled label={t("roots")}>
					<Input data-tasks-roots onValueChange={(value: string) => type({ roots: value })} value={roots} />
				</Labelled>
				<Labelled label={t("folder")}>
					<Input onValueChange={(value: string) => type({ folder: value })} value={folder} />
				</Labelled>
				<Labelled label={t("bookmark")}>
					<Input onValueChange={(value: string) => type({ bookmark: value })} value={bookmark} />
				</Labelled>
				{changed ? <ErrorLine text={t("settingsChanged", saved.roots, saved.folder, saved.bookmark)} /> : null}
				<Stack direction="row" gap="small">
					<Button
						data-tasks-save
						disabled={edit === undefined}
						hierarchy="secondary"
						onClick={save}
						pending={action.pending}
					>
						{t("save")}
					</Button>
					{edit === undefined ? null : (
						<Button disabled={action.pending} hierarchy="tertiary" onClick={() => setEdit(undefined)}>
							{t("cancel")}
						</Button>
					)}
				</Stack>
				<ErrorLine text={action.error} />
			</Stack>
		</details>
	);
}
