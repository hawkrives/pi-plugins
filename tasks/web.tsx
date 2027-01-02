// The Tasks page: start a task, open or finish one, and where to look for repositories. A tile on Home and a button in
// the coding app's sidebar lead to it.

import { Button, Field, Fieldset, Heading, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	appView,
	CheckRow,
	ErrorLine,
	homePath,
	navigate,
	pageHold,
	type RequestFormProps,
	RowList,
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
import { CodingRailActions, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { firstOffered, ModelPicker, shownChoice, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ClonePicker, LoadingStatus, NotReady, PageColumn, READING, SELECTABLE, Secondary } from "../shared/page.tsx";
import { revealed } from "../shared/revealed.ts";
import { titleModel } from "../shared/title.ts";
import {
	AddRequest,
	type FinishReport,
	FinishRequest,
	type FoundRepo,
	type From,
	McpRequest,
	type NewPull,
	OwnUser,
	type PushRepo,
	PushRequest,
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
import { FinishHold, finishAction } from "./finish.tsx";
import { TasksIcon } from "./icon.tsx";
import { Details, Left } from "./left.tsx";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";
import { TasksRail } from "./rail.tsx";
import { type Asked, type Chosen, FromRequest, NO_REQUEST, requestStart, StartsAt } from "./starts.tsx";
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
	thingPage(self, OwnUser, {
		title: messages.message("ownUser"),
		icon: TasksIcon,
		views: [],
		configuration: true,
	});
	appView(self, { id: TasksApp, title: messages.message("title"), icon: TasksIcon, component: TasksPage });
	homePart(self, { slot: "tile", part: tasksPlugin.id("tile"), component: TasksTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: tasksPlugin.id("rail"), order: 3, component: RailButton },
		// Just above the rail's own tree of places.
		{ slot: "body", part: tasksPlugin.id("project"), order: 49, component: TasksRail },
	]);
	self.contribute(CodingRailActions, [finishAction]);
	pageHold(self, FinishHold);
	requestForm(self, AddRequest);
	requestForm(self, McpRequest);
	requestForm(self, StartRequest, StartForm);
	requestForm(self, PushRequest, PushForm);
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
				<Clones from={input.from} sources={input.sources} />
				<Model at={workspace} choice={input.model} />
				<div data-tasks-runs-as={input.ownUser ? "own" : "you"}>
					<Secondary>{t(input.ownUser ? "ownUser" : "asYou")}</Secondary>
				</div>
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

/** All that goes to the remote, then the choice. */
function PushForm({
	input,
	canAnswer,
	pending,
	refreshing,
	answer,
}: RequestFormProps<{ repos: PushRepo[]; pulls: NewPull[] }, { allow: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-tasks-push-request gap="large">
			{input.repos.map((repo) => {
				const pull = input.pulls.find((each) => each.repo === repo.name);
				const files = repo.more > 0 ? [...repo.files, t("pushMore", repo.more)] : repo.files;
				return (
					<Stack align="stretch" data-tasks-push={repo.name} gap="small" key={repo.name}>
						<div style={{ overflowWrap: "anywhere" }}>
							<strong>{repo.name}</strong>
							<div>
								<Secondary>{t("pushTo", repo.bookmark, repo.remote)}</Secondary>
							</div>
						</div>
						{repo.workflows ? <ErrorLine text={t("pushWorkflows")} /> : null}
						{repo.commits.length === 0 ? null : <Details lines={repo.commits} title={t("pushCommits")} />}
						{repo.replaced.length === 0 ? null : <Details lines={repo.replaced} title={t("pushReplaced")} />}
						{/* The list's own room: a scrolling box cuts off what hangs outside it. */}
						<div
							style={{
								maxBlockSize: "16rem",
								overflowY: "auto",
								paddingInlineStart: "var(--semantic-dimension-space-padding-x-small)",
							}}
						>
							<Details lines={files} title={t("pushFiles")} />
						</div>
						{pull === undefined ? null : (
							<div data-selectable>
								<Secondary>{t("pushPull", pull.draft === true)}</Secondary>
								<div style={READING}>
									<strong>{revealed(pull.title)}</strong>
								</div>
								<div style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
									{revealed(pull.body)}
								</div>
							</div>
						)}
					</Stack>
				);
			})}
			<Secondary>{t("pushesAs")}</Secondary>
			{canAnswer || refreshing ? (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-tasks-allow disabled={refreshing} onClick={() => answer({ allow: true })} pending={pending}>
						{t("allowPush")}
					</Button>
					<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => answer({ allow: false })}>
						{t("declinePush")}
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
						<Clones sources={worker.sources} />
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

/** The clones a proposed task would have, and the branches some start from. */
function Clones({ sources, from = [] }: { readonly sources: readonly string[]; readonly from?: From[] | undefined }) {
	const { t } = useMessages(messages);
	return (sources.length === 0 ? [t("noRepo")] : sources).map((source) => {
		const start = from.find((each) => each.source === source);
		return (
			<div data-tasks-source key={source}>
				<Secondary>{source}</Secondary>
				{start === undefined ? null : (
					<div data-selectable style={{ ...SELECTABLE, overflowWrap: "anywhere" }}>
						<div>
							{t(start.carryOn ? "carries" : "reviews", start.branch, start.remote ?? "origin")}
							{start.carryOn && start.author !== undefined
								? `. ${t("carryTheirs", revealed(start.author))}`
								: ""}
						</div>
						{start.url === undefined ? null : (
							<Secondary>
								{start.url} {start.title === undefined ? "" : revealed(start.title)}
							</Secondary>
						)}
					</div>
				)}
			</div>
		);
	});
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
			<Starting held={held} />
		</PageColumn>
	);
}

function Starting({ held }: { readonly held: HeldTasks }) {
	const possible = useOwnUsers(held);
	return (
		<>
			<NewTask held={held} possible={possible} />
			<SettingsForm held={held} possible={possible} />
		</>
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

/** Whether this computer can give a task a user of its own; `false` while it isn't known. */
function useOwnUsers(held: HeldTasks): boolean {
	const asking = useAction(held);
	const [possible, setPossible] = useState(false);
	const ask = useEffectEvent(async () => {
		const manage = held.can.manage;
		if (manage === undefined) return;
		const result = await asking.run((ctx) => manage.ownUsers({}, ctx));
		if (result.kind === "done") setPossible(result.value);
	});
	useEffect(() => {
		void ask();
	}, []);
	return possible;
}

function NewTask({ held, possible }: { readonly held: HeldTasks; readonly possible: boolean }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const finding = useAction(held);
	const starting = useAction(held);
	const [found, setFound] = useState<readonly FoundRepo[]>();
	const [picked, setPicked] = useState<readonly string[]>([]);
	const [prompt, setPrompt] = useState("");
	const [asked, setAsked] = useState<Asked>(NO_REQUEST);
	/** The picked clones that start from a branch, by their path. */
	const [branches, setBranches] = useState<Readonly<Record<string, Chosen>>>({});
	const [place, setPlace] = useState<WorkspaceId>();
	const [model, setModel] = useState<ModelChoice>();
	/** Whether it gets a user of its own, once chosen here. */
	const [apart, setApart] = useState<boolean>();
	const ownUser = possible && (apart ?? held.data.settings.ownUser === true);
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
	const request = requestStart(asked);
	// A clone the request is for starts where the request says.
	const others = picked.filter((source) => source !== request?.source);
	const chosenBranches = others.flatMap((source) => {
		const branch = branches[source];
		return branch === undefined ? [] : [{ source, ...branch }];
	});
	const from: From[] = [
		...(request ? [request] : []),
		...chosenBranches.map(({ way, ...branch }) => ({ ...branch, carryOn: way === "carry" })),
	];
	/** Something was asked for and not said whole: a branch without what to do with it, or a link not looked up. */
	const unsaid = request === undefined || chosenBranches.some(({ way }) => way === "");
	const none = picked.length === 0 && asked.link.trim() === "";
	const start = async () => {
		const chosen = shownModel === null ? {} : { model: shownModel };
		const small = titleModel(models, shownModel);
		const titler = small === undefined ? {} : { titleModel: small };
		const result = await starting.run((ctx) =>
			manage.create({ prompt, sources: [...picked], from, ownUser, ...chosen, ...titler }, ctx),
		);
		if (result.kind === "done") links.open({ kind: "workspace", workspace: result.value.session }, IN_CODING);
	};
	return (
		<Stack align="stretch" gap="medium">
			<Heading level={2}>{t("newTask")}</Heading>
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
			{possible ? (
				<RowList>
					<CheckRow
						checked={ownUser}
						data={{ "data-tasks-own-user": "" }}
						description={t("ownUserNote")}
						label={t("ownUser")}
						onChange={setApart}
					/>
				</RowList>
			) : null}
			<FromRequest asked={asked} held={held} onChange={setAsked} />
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
			{others.map((source) => (
				<StartsAt
					chosen={branches[source]}
					held={held}
					key={source}
					name={found?.find((each) => each.path === source)?.name ?? source}
					onChange={(next) => {
						const { [source]: _old, ...rest } = branches;
						setBranches(next === undefined ? rest : { ...rest, [source]: next });
					}}
					source={source}
				/>
			))}
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Button
					data-tasks-start
					disabled={prompt.trim() === "" || unsaid}
					onClick={start}
					pending={starting.pending}
				>
					{t(none ? "startNone" : "start")}
				</Button>
				<LoadingStatus label={starting.pending ? t(none ? "startingNone" : "starting") : undefined} />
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
					<Secondary>
						{task.repos.length === 0
							? t("noRepo")
							: task.repos
									.map(({ name, from }) => (from === undefined ? name : `${name} (${from.branch})`))
									.join(", ")}
					</Secondary>
					{task.machine === undefined ? null : (
						<div data-tasks-apart>
							<Secondary>{t("ownUser")}</Secondary>
						</div>
					)}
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

type Draft = {
	readonly roots: string;
	readonly folder: string;
	readonly bookmark: string;
	readonly ownUser: boolean;
};

function SettingsForm({ held, possible }: { readonly held: HeldTasks; readonly possible: boolean }) {
	const { t } = useMessages(messages);
	const { settings } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const saved: Draft = { ...settings, roots: settings.roots.join(", "), ownUser: settings.ownUser === true };
	const now = JSON.stringify(settings);
	/** What the person typed, and the settings they typed it over; none: the fields follow what is saved. */
	const [edit, setEdit] = useState<{ readonly draft: Draft; readonly over: string }>();
	if (manage === undefined) return null;
	const { roots, folder, bookmark, ownUser } = edit?.draft ?? saved;
	const type = (change: Partial<Draft>) =>
		setEdit({ draft: { roots, folder, bookmark, ownUser, ...change }, over: edit?.over ?? now });
	const changed = edit !== undefined && edit.over !== now;
	const save = async () => {
		// Saved elsewhere meanwhile: the first press only says that the person has seen it.
		if (changed) return setEdit({ ...edit, over: now });
		const next = {
			roots: roots.split(",").flatMap((root) => (root.trim() === "" ? [] : [root.trim()])),
			folder: folder.trim(),
			bookmark: bookmark.trim(),
			ownUser,
		};
		const result = await action.run((ctx) => manage.configure(next, ctx));
		if (result.kind === "done") setEdit(undefined);
	};
	return (
		<details data-tasks-settings>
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
				{possible ? (
					<RowList>
						<CheckRow
							checked={ownUser}
							data={{ "data-tasks-own-user-usually": "" }}
							label={t("ownUserUsually")}
							onChange={(on) => type({ ownUser: on })}
						/>
					</RowList>
				) : null}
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
