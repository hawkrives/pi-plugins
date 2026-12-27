// The Tasks page: start a task, open or finish one, and where to look for repositories. A tile on Home and a button in
// the coding app's sidebar lead to it.

import { Button, Input, Text, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	appView,
	BuildIcon,
	CheckRow,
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
import { type CSSProperties, useEffect, useEffectEvent, useId, useLayoutEffect, useState } from "react";
import {
	AddRequest,
	type FinishReport,
	FinishRequest,
	type FoundRepo,
	leftBy,
	type StartInput,
	StartRequest,
	type Task,
	TasksApp,
	TasksHome,
	TasksKind,
} from "./contract.ts";
import { TaskParts } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";

const READ = ["tasks", "settings"] as const;
const HOME_READ = ["thing"] as const;
const NOTHING = [] as const;

export default defineFacet((host, self) => {
	host.serve(TaskParts, { compose: (table) => table.flatMap(({ value }) => value) });
	thingPage(self, TasksKind, {
		title: messages.message("title"),
		icon: BuildIcon,
		views: [],
		configuration: true,
	});
	appView(self, { id: TasksApp, title: messages.message("title"), icon: BuildIcon, component: TasksPage });
	homePart(self, { slot: "tile", part: tasksPlugin.id("tile"), component: TasksTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: tasksPlugin.id("rail"), order: 3, component: RailButton },
	]);
	requestForm(self, AddRequest);
	requestForm(self, StartRequest, StartForm);
	requestForm(self, FinishRequest, FinishForm);
	self.contribute(Translations, messages.translations);
});

/** All of what the new agent would get, then the choice. */
function StartForm({
	input,
	canAnswer,
	pending,
	refreshing,
	answer,
}: RequestFormProps<StartInput, { allow: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<div data-tasks-start-request style={COLUMN}>
			<div>
				<strong>{input.name}</strong>
				{input.sources.map((source) => (
					<div key={source}>
						<Text>{source}</Text>
					</div>
				))}
			</div>
			<div style={{ maxHeight: "24rem", overflowY: "auto", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
				{input.prompt}
			</div>
			{canAnswer || refreshing ? (
				<div style={ROW}>
					<Button data-tasks-allow disabled={refreshing} onClick={() => answer({ allow: true })} pending={pending}>
						{t("allow")}
					</Button>
					<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => answer({ allow: false })}>
						{t("decline")}
					</Button>
				</div>
			) : null}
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
			iconStart={<AddIcon />}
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

const COLUMN: CSSProperties = { display: "flex", flexDirection: "column", gap: "0.75rem" };
const ROW: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" };

type HeldTasks = ThingViewProps<typeof TasksKind, typeof READ>["held"];

function TasksPage() {
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), READ);
	if (tasks.kind !== "ready") {
		const error = tasks.kind === "failed" ? tasks.error : home.kind === "failed" ? home.error : undefined;
		return <ErrorLine text={error} />;
	}
	const { held } = tasks;
	return (
		<div style={{ height: "100%", overflowY: "auto" }}>
			<div style={{ ...COLUMN, gap: "2.5rem", maxWidth: "42rem", margin: "0 auto", padding: "1rem" }}>
				<Current held={held} />
				<NewTask held={held} />
				<SettingsForm held={held} key={JSON.stringify(held.data.settings)} />
			</div>
		</div>
	);
}

/** More clones than this show a field to filter them. */
const FILTER_FROM = 8;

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
	const [filter, setFilter] = useState("");
	const look = useEffectEvent(async () => {
		if (manage === undefined) return;
		const result = await finding.run((ctx) => manage.repos({}, ctx));
		if (result.kind === "done") setFound(result.value);
	});
	useEffect(() => {
		void look();
	}, []);
	if (manage === undefined) return null;
	const start = async () => {
		const result = await starting.run((ctx) => manage.create({ name, prompt, sources: [...picked] }, ctx));
		if (result.kind === "done") links.open({ kind: "workspace", workspace: result.value.session }, IN_CODING);
	};
	const wanted = filter.toLowerCase();
	const shown = (found ?? []).filter(({ path }) => picked.includes(path) || path.toLowerCase().includes(wanted));
	return (
		<section style={COLUMN}>
			<h2>{t("newTask")}</h2>
			<Labelled label={t("name")}>
				{(id) => <Input data-tasks-name id={id} onValueChange={(value: string) => setName(value)} value={name} />}
			</Labelled>
			<Labelled label={t("prompt")}>
				{(id) => (
					<TextArea
						data-tasks-prompt
						id={id}
						onValueChange={(value: string) => setPrompt(value)}
						rows={5}
						value={prompt}
					/>
				)}
			</Labelled>
			<h3>{t("repos")}</h3>
			{(found?.length ?? 0) > FILTER_FROM ? (
				<Input
					aria-label={t("filter")}
					onValueChange={(value: string) => setFilter(value)}
					placeholder={t("filter")}
					value={filter}
				/>
			) : null}
			{found?.length === 0 ? <Text>{t("noRepos")}</Text> : null}
			<div style={{ maxHeight: "20rem", overflowY: "auto" }}>
				{shown.map((repo) => (
					<CheckRow
						checked={picked.includes(repo.path)}
						data={{ "data-tasks-repo": repo.name }}
						description={repo.path}
						key={repo.path}
						label={repo.name}
						onChange={(on) =>
							setPicked((now) => (on ? [...now, repo.path] : now.filter((path) => path !== repo.path)))
						}
					/>
				))}
			</div>
			<ErrorLine text={finding.error} />
			<div style={ROW}>
				<Button
					data-tasks-start
					disabled={name.trim() === "" || picked.length === 0}
					onClick={start}
					pending={starting.pending}
				>
					{t("start")}
				</Button>
				{starting.pending ? <Text>{t("starting")}</Text> : null}
			</div>
			<ErrorLine text={starting.error} />
		</section>
	);
}

function Labelled({ label, children }: { readonly label: string; readonly children: (id: string) => React.ReactNode }) {
	const id = useId();
	return (
		<div style={{ ...COLUMN, gap: "0.25rem" }}>
			<label htmlFor={id}>{label}</label>
			{children(id)}
		</div>
	);
}

function Current({ held }: { readonly held: HeldTasks }) {
	const { t } = useMessages(messages);
	const { tasks } = held.data;
	if (tasks.length === 0) return null;
	return (
		<section style={COLUMN}>
			<h2>{t("current")}</h2>
			{tasks.map((task) => (
				<TaskRow held={held} key={task.session} task={task} />
			))}
		</section>
	);
}

function TaskRow({ held, task }: { readonly held: HeldTasks; readonly task: Task }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const links = useLinks();
	const checking = useAction(held);
	const finishing = useAction(held);
	const parts = useRegistry(TaskParts);
	const [report, setReport] = useState<FinishReport>();
	const { session } = task;
	const check = async () => {
		const result = await checking.run((ctx) => manage!.report({ session }, ctx));
		if (result.kind === "done") setReport(result.value);
	};
	const finish = async (accepted: string[]) => {
		const result = await finishing.run((ctx) => manage!.finish({ session, accepted }, ctx));
		// Something changed since the report: show what is there now.
		if (result.kind === "failed") await check();
	};
	return (
		<div data-tasks-task={task.slug} style={COLUMN}>
			<div style={ROW}>
				<div style={{ flex: "1 1 12rem" }}>
					<div>{task.name}</div>
					<Text>{task.repos.map((repo) => repo.name).join(", ")}</Text>
				</div>
				<Button
					onClick={() => links.open({ kind: "workspace", workspace: session }, IN_CODING)}
					hierarchy="tertiary"
				>
					{t("open")}
				</Button>
				{manage === undefined || report !== undefined ? null : (
					<Button data-tasks-check onClick={check} pending={checking.pending} hierarchy="tertiary">
						{t("finish")}
					</Button>
				)}
			</div>
			{parts?.map(({ part, component: Part }) => (
				<Part key={part} session={session} />
			))}
			{checking.pending ? <Text>{t("checking")}</Text> : null}
			{report === undefined ? null : (
				<Left onCancel={() => setReport(undefined)} onFinish={finish} pending={finishing.pending} report={report} />
			)}
			<ErrorLine text={checking.error ?? finishing.error} />
		</div>
	);
}

/** What finishing leaves behind, and the choice. */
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
	return (
		<div data-tasks-report style={COLUMN}>
			<Text>{t(left.length === 0 ? "safe" : "unsafe")}</Text>
			{report.repos.map(({ name, state, details }) =>
				state === "clean" ? null : <Details key={name} lines={details} title={t(state, name)} />,
			)}
			{report.others.length === 0 ? null : <Details lines={report.others} title={t("others")} />}
			{canAnswer ? (
				<div style={ROW}>
					<Button data-tasks-finish onClick={() => onFinish(left)} pending={pending}>
						{t(left.length === 0 ? "finishNow" : "discard")}
					</Button>
					<Button disabled={pending} onClick={onCancel} hierarchy="tertiary">
						{later ?? t("cancel")}
					</Button>
				</div>
			) : null}
		</div>
	);
}

function Details({ title, lines }: { readonly title: string; readonly lines: readonly string[] }) {
	return (
		<div>
			<div>{title}</div>
			<ul style={{ paddingInlineStart: "1.25rem", overflowWrap: "anywhere" }}>
				{lines.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ul>
		</div>
	);
}

function SettingsForm({ held }: { readonly held: HeldTasks }) {
	const { t } = useMessages(messages);
	const { settings } = held.data;
	const manage = held.can.manage;
	const action = useAction(held);
	const [roots, setRoots] = useState(settings.roots.join(", "));
	const [folder, setFolder] = useState(settings.folder);
	const [bookmark, setBookmark] = useState(settings.bookmark);
	if (manage === undefined) return null;
	const save = () =>
		action.run((ctx) =>
			manage.configure(
				{
					roots: roots.split(",").flatMap((root) => (root.trim() === "" ? [] : [root.trim()])),
					folder: folder.trim(),
					bookmark: bookmark.trim(),
				},
				ctx,
			),
		);
	return (
		<details>
			<summary>{t("settings")}</summary>
			<div style={{ ...COLUMN, paddingBlock: "0.75rem" }}>
				<Labelled label={t("roots")}>
					{(id) => <Input id={id} onValueChange={(value: string) => setRoots(value)} value={roots} />}
				</Labelled>
				<Labelled label={t("folder")}>
					{(id) => <Input id={id} onValueChange={(value: string) => setFolder(value)} value={folder} />}
				</Labelled>
				<Labelled label={t("bookmark")}>
					{(id) => <Input id={id} onValueChange={(value: string) => setBookmark(value)} value={bookmark} />}
				</Labelled>
				<Button onClick={save} pending={action.pending} style={{ alignSelf: "start" }}>
					{t("save")}
				</Button>
				<ErrorLine text={action.error} />
			</div>
		</details>
	);
}
