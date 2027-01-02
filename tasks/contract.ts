// The tasks of a Pi (one thing, seeded), the request an agent raises to add repositories, and the object that tells an
// owner's page where the tasks are.

import {
	admin,
	agentTool,
	arr,
	bool,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	SessionId,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";

export { messages };

const Path = str({ min: 1, max: 4096 });

const Branch = str({ min: 1, max: 200 });
const Remote = str({ min: 1, max: 100 });
const Url = str({ min: 1, max: 2000 });

/** The branch a repository of a task starts from, instead of the default one. */
const StartedFrom = obj({
	branch: Branch,
	remote: Remote,
	/** The pull or merge request it was started from. */
	url: opt(Url),
	/** The task made the clone's local bookmark of that name. */
	made: opt(bool()),
});

/**
 * A repository in a task: its folder's name there, the clone it comes from, the bookmark its work goes on. One that
 * reviews a branch (`from`) has none: `""`.
 */
export const TaskRepo = obj({
	name: str({ max: 100 }),
	source: Path,
	bookmark: str({ max: 200 }),
	from: opt(StartedFrom),
});
export type TaskRepo = Static<typeof TaskRepo>;

/**
 * A task: its session, its name, its folder's name (also its jj workspaces'), its folder, its repositories. A worker has
 * its `coordinator`, and what the two of them have had since a person wrote to either.
 */
export const Task = obj({
	session: SessionId,
	name: str({ max: 200 }),
	slug: str({ max: 60 }),
	folder: Path,
	repos: arr(TaskRepo, { max: 20 }),
	coordinator: opt(SessionId),
	/** Messages and notices between a worker and its coordinator since a person wrote to either. */
	unseen: opt(int({ min: 0 })),
	/** A worker whose run waits on a request. */
	waiting: opt(bool()),
	/** The newest input of a person's that reset `unseen`, in the worker's session and in its coordinator's. */
	heardHere: opt(int({ min: 0 })),
	heardAbove: opt(int({ min: 0 })),
	/** The machine of a task that has a user of its own (`OwnUser`), which its folder is on. */
	machine: opt(str()),
});
export type Task = Static<typeof Task>;

/** A clone a task can use. */
export const FoundRepo = obj({ name: str(), path: Path });
export type FoundRepo = Static<typeof FoundRepo>;

export const Settings = obj({
	roots: arr(Path, { max: 20 }),
	folder: Path,
	bookmark: str({ min: 1, max: 100, pattern: "^[A-Za-z0-9._/{}-]*\\{task\\}[A-Za-z0-9._/{}-]*$" }),
	/** New tasks get a user of their own, where this computer can give them one. */
	ownUser: opt(bool()),
});
export type Settings = Static<typeof Settings>;

/**
 * What finishing would leave behind in one repository (`details`: its commits not pushed or with conflicts, or why it
 * is broken), and the files it would delete.
 */
export const RepoState = obj({
	name: str(),
	state: oneOf("clean", "unpushed", "conflicts", "untracked", "broken"),
	details: arr(str()),
	untracked: opt(arr(str())),
	ignored: opt(arr(str())),
	/** Repositories inside its checkout. */
	nested: opt(arr(str())),
});
export type RepoState = Static<typeof RepoState>;

export const FinishReport = obj({ repos: arr(RepoState), others: arr(str()) });
export type FinishReport = Static<typeof FinishReport>;

/**
 * What a person accepts by finishing: every line they were shown of what stays behind or goes. Anything with a line not
 * among them refuses to finish.
 */
export function leftBy({ repos, others }: FinishReport): string[] {
	return [
		...repos.flatMap(({ name, state, details, untracked = [], ignored = [], nested = [] }) => [
			...(state === "clean" ? [] : details.map((line) => `${name}:${state}:${line}`)),
			...untracked.map((line) => `${name}:untracked:${line}`),
			...nested.map((line) => `${name}:nested:${line}`),
			...ignored.map((line) => `${name}:ignored:${line}`),
		]),
		...others.map((name) => `/${name}`),
	];
}

/** Whether something is left that a person should think about: ignored files alone only inform. */
export function blocks({ repos, others }: FinishReport): boolean {
	return others.length > 0 || repos.some(({ state, nested = [] }) => state !== "clean" || nested.length > 0);
}

/** Whether finishing takes anything that only a person can bring back: all but what tools filled, and fill again. */
export function loses(report: FinishReport): boolean {
	const ignored = report.repos.flatMap((repo) => repo.ignored ?? []);
	return blocks(report) || ignored.some((line) => !line.endsWith("/ (generated)"));
}

const Sources = arr(Path, { min: 1, max: 20 });
/** The clones of a task to be started; none: it has no repository. */
const TaskSources = arr(Path, { max: 20 });

/** A branch a task is to start from, in the clone at `source`. */
export const From = obj({
	source: Path,
	branch: Branch,
	/** Left out: the clone's `origin`, or its only remote. */
	remote: opt(Remote),
	/** Its pushes update the branch; else it only reviews it. */
	carryOn: bool(),
	/** The request, its title and its author, for the person to read. */
	url: opt(Url),
	title: opt(str({ max: 300 })),
	author: opt(str({ max: 100 })),
});
export type From = Static<typeof From>;
const Froms = arr(From, { max: 20 });

/** As an agent asks for one: a request's link, or a clone and its branch. */
export const AskedFrom = obj({
	url: opt(Url),
	source: opt(Path),
	branch: opt(Branch),
	carryOn: bool(),
});
export type AskedFrom = Static<typeof AskedFrom>;

const PROPOSED = {
	name: str({ min: 1, max: 200 }),
	prompt: str({ min: 1, max: 20_000 }),
	sources: TaskSources,
	/** Left out: the person's usual default. */
	model: opt(ModelChoice),
};
/** A task an agent proposes: short enough that a person can read all of it. */
export const Proposed = obj({ ...PROPOSED, from: opt(arr(AskedFrom, { max: 20 })) });
/**
 * The same as a person is asked about it, its branches found: whether it gets a user of its own isn't the agent's to say.
 */
export const StartInput = obj({ ...PROPOSED, from: opt(Froms), ownUser: opt(bool()) });
export type StartInput = Static<typeof StartInput>;

/** Past this many messages and notices without a person, a worker and its coordinator are paused. */
export const UNSEEN_MAX = 20;

/** A worker a coordinator proposes: a task of its own. */
export const WorkerInput = obj({
	name: str({ min: 1, max: 40 }),
	sources: TaskSources,
	prompt: str({ min: 1, max: 20_000 }),
	/** Where its checkouts start: the default branch (left out), or the coordinator's last commit. */
	from: opt(oneOf("default", "coordinator")),
	model: opt(ModelChoice),
});
export type WorkerInput = Static<typeof WorkerInput>;

const Workers = arr(WorkerInput, { min: 1, max: 8 });

/** What became of one proposed worker. */
export const WorkerStarted = obj({ name: str(), session: opt(SessionId), error: opt(str()) });

/** One of a coordinator's workers, as it is now. */
export const Worker = obj({
	name: str(),
	session: SessionId,
	repos: arr(str()),
	state: oneOf("needs-you", "failed", "idle", "working"),
	/** No more messages or notices until a person writes to either side. */
	paused: bool(),
	/** Its session is archived or deleted while its task is still there. */
	archived: bool(),
	/** Its latest answer. */
	answer: opt(str()),
});
export type Worker = Static<typeof Worker>;

/** What a worker's own session tells of itself: each reaches its coordinator once. */
export const Notice = obj({
	kind: oneOf("ended", "failed", "stopped", "needs-you", "resumed"),
	text: str({ max: 3000 }),
	id: str({ max: 200 }),
});
export type Notice = Static<typeof Notice>;

/** What a push does in one repository, as the person's clone tells it. */
export const PushRepo = obj({
	name: str(),
	/** The remote's address. */
	remote: str(),
	bookmark: str(),
	commit: str(),
	/** The commit the remote's branch is at; `""`: there is none. */
	before: str(),
	/** The commits that are new to the remote, newest first. */
	commits: arr(str()),
	/** The commits on the remote's branch that go. */
	replaced: arr(str()),
	/** The files the commits change; for a rewritten branch, all that it changes. */
	files: arr(str()),
	/** How many more files there are. */
	more: int({ min: 0 }),
	/** Whether they change what GitHub runs by itself. */
	workflows: bool(),
});
export type PushRepo = Static<typeof PushRepo>;

/** A pull request to open once its repository is pushed. */
export const NewPull = obj({
	repo: str({ min: 1, max: 100 }),
	title: str({ min: 1, max: 250 }),
	body: str({ max: 20_000 }),
	draft: opt(bool()),
});
export type NewPull = Static<typeof NewPull>;
const NewPulls = arr(NewPull, { max: 20 });

/** What became of one repository's push, or of bringing in what the remote has. */
export const RemoteState = obj({
	name: str(),
	error: opt(str()),
	/** The pull request of the task's bookmark, as GitHub's `gh` tells it in JSON. */
	pull: opt(str()),
});
export type RemoteState = Static<typeof RemoteState>;

/** An MCP server Pi runs, and whether a task with a user of its own may use it. */
export const McpChoice = obj({ name: str(), allowed: bool() });
export type McpChoice = Static<typeof McpChoice>;

const McpAsked = obj({ server: str(), name: str({ max: 200 }) });

/** A pull or merge request, as a task can be started from it. */
export const Request = obj({
	url: str(),
	/** `owner/repo#12` or `group/project!12`. */
	label: str(),
	title: str(),
	author: str(),
	/** The person's login on that forge. */
	me: str(),
	state: oneOf("open", "merged", "closed"),
	branch: str(),
	/** The clones of its project; `remote`: the one that has its branch, `""` where the clone lacks the fork's. */
	clones: arr(obj({ source: str(), remote: str() })),
	/** The project its branch is in: a fork's for one from a fork. */
	head: str(),
});
export type Request = Static<typeof Request>;

export const TasksApp = tasksPlugin.view("app");

export const TasksKind = tasksPlugin.thing("tasks", {
	version: 1,
	state: {
		tasks: arr(Task),
		settings: Settings,
		/** The workspace of the project the tasks' sessions live in; `""`: not made yet. */
		project: str(),
	},
	methods: {
		/** The clones on this device, under the settings' roots. */
		repos: method(obj({}), arr(FoundRepo)),
		/**
		 * Makes the task's folder with a workspace of each clone (there may be none), its session, and sends `prompt`.
		 * With no `name`, `titleModel` reads the prompt and names it; failing that, the prompt's first words do.
		 */
		create: method(
			obj({
				name: opt(str({ min: 1, max: 200 })),
				prompt: str({ max: 100_000 }),
				sources: arr(Path, { max: 20 }),
				/** The repositories that start from a branch; their clones count as `sources`. */
				from: opt(Froms),
				model: opt(ModelChoice),
				ownUser: opt(bool()),
				titleModel: opt(ModelChoice),
			}),
			obj({ session: SessionId }),
		),
		/** As `create`, for the calling agents, once a person said yes to `request`: the task is that person's. */
		start: method(obj({ request: str(), task: StartInput }), obj({ session: SessionId })),
		/** The branches on the remotes of the clone at `source`, fetched now, but for the default one. */
		branches: method(obj({ source: Path }), arr(obj({ remote: str(), branch: str() }))),
		/** The pull or merge request a link names, and the clones of its project. */
		lookUp: method(obj({ url: Url }), Request),
		/** For the calling agents: the branches they ask for, found, and the clones the task then has. */
		resolveFrom: method(
			obj({ sources: arr(Path, { max: 20 }), from: arr(AskedFrom, { max: 20 }) }),
			obj({ sources: arr(Path, { max: 20 }), from: Froms }),
		),
		/** Whether this computer can give a task a user of its own. */
		ownUsers: method(obj({}), bool()),
		/** Whether a task the calling agents propose gets a user of its own; one that has one proposes only such. */
		startsApart: method(obj({}), bool()),
		/** What pushing the calling agents' task would do now, by repository; those with nothing to push are left out. */
		toPush: method(obj({ repos: arr(str(), { max: 20 }) }), arr(PushRepo)),
		/** Pushes, as the person who said yes to `request`, what they were shown, and opens `pulls`. */
		push: method(obj({ request: str(), repos: arr(PushRepo), pulls: NewPulls }), arr(RemoteState)),
		/** The MCP servers Pi runs, for the calling agents' task, which has a user of its own. */
		mcpServers: method(obj({}), arr(McpChoice)),
		/** The one named `name` of those the task can't use yet; refused where there is none. */
		findMcp: method(obj({ name: str() }), McpAsked),
		/** Shows the task's session the server a person said yes to in `request`. */
		allowMcp: method(obj({ request: str(), server: str() })),
		/** Brings what the remotes have now to the calling agents' task, which can't reach them. */
		refresh: method(obj({}), arr(RemoteState)),
		/** The Tasks project, whose Session defaults new tasks take; Pi before the first task. */
		place: method(obj({}), WorkspaceId),
		/** What finishing `session`'s task would leave behind now. */
		report: method(obj({ session: SessionId }), FinishReport),
		/** Finishes a task: refused while anything is left that `accepted` doesn't name (`leftBy`). */
		finish: method(obj({ session: SessionId, accepted: arr(str()) })),
		/** What finishing the calling agents' own task would leave behind now. */
		mineLeft: method(obj({}), FinishReport),
		/**
		 * Finishes the calling agents' own task once their answer ends, after a person said yes to `request`, having seen
		 * what `accepted` names (`leftBy`). Anything else left by then stops it, and the session is told.
		 */
		finishMine: method(obj({ request: str(), accepted: arr(str()) })),
		configure: method(Settings),
		/** The calling agents' own task; none: an empty list. */
		mine: method(obj({}), arr(Task, { max: 1 })),
		/** Adds clones to the calling agents' own task. Its tool asks a person first. */
		add: method(obj({ sources: Sources }), Task),
		/** Starts workers of the calling agents' task, after a person said yes to `request`. */
		startWorkers: method(obj({ request: str(), workers: Workers }), arr(WorkerStarted)),
		/** The calling agents' task's workers. */
		workers: method(obj({}), arr(Worker)),
		/** Why these workers of the calling agents' task can't be started, before anyone is asked; `""`: they can. */
		checkWorkers: method(obj({ workers: Workers }), str()),
		/** The calling agents, a worker's, have something their coordinator should know. */
		notice: method(Notice),
		/** Whether the calling agents may message `to`: not while a pair the two count against is paused. */
		mayTell: method(obj({ to: SessionId }), bool()),
		/** The calling agents messaged `to`. */
		told: method(obj({ to: SessionId })),
		/** The newest input a person wrote to the calling agents: a newer one than seen starts their pairs again. */
		heard: method(obj({ input: int({ min: 0 }) })),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: [
				"tasks",
				"settings",
				"project",
				"repos",
				"create",
				"branches",
				"lookUp",
				"report",
				"finish",
				"configure",
				"place",
				"ownUsers",
			],
			atLeast: admin,
		},
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: [
				"repos",
				"mine",
				"add",
				"start",
				"resolveFrom",
				"startsApart",
				"toPush",
				"push",
				"refresh",
				"mcpServers",
				"findMcp",
				"allowMcp",
				"mineLeft",
				"finishMine",
				"startWorkers",
				"checkWorkers",
				"workers",
				"notice",
				"mayTell",
				"told",
				"heard",
			],
			atLeast: viewer,
		},
	},
	seed: { name: "Tasks", input: {} },
});

/** The adding tool's installed name: the gate's key. */
export const ADD_TOOL = agentTool(TasksKind.name, "add-repos");

/** Add these clones to the session's task? */
export const AddRequest = tasksPlugin.request("add-repos", {
	version: 1,
	input: obj({ sources: Sources }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ sources }) => `Add to this task: ${sources.join(", ")}`,
	waiting: "Waiting for a person to allow the repositories",
});

/** The starting tool's installed name. */
export const START_TOOL = agentTool(TasksKind.name, "start");

/**
 * Start this task? Version 2 (0.6.0 changed it, 0.6.1 says so): the input's `model`. Version 3: its `ownUser`.
 * Version 4: no `sources`. Version 5: `from`.
 */
export const StartRequest = tasksPlugin.request("start", {
	version: 5,
	migrate: {
		input: (old) => old as unknown as StartInput,
		answer: (old) => old as unknown as { allow: boolean },
	},
	input: StartInput,
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("startTitle"),
	describe: ({ name, sources, from = [], model }) => {
		const where = sources.length === 0 ? "with no repository" : `in ${sources.join(", ")}`;
		const branches = from.map(
			({ branch, carryOn }) => `, ${carryOn ? "carrying on" : "reviewing"} the branch ${branch}`,
		);
		const on = model === undefined ? "your default model" : `${model.model} (thinking: ${model.thinking})`;
		return `Start the task ${JSON.stringify(name)} ${where}${branches.join("")}, on ${on}`;
	},
	waiting: "Waiting for a person to allow the task",
});

/** The pushing tool's installed name, and the one that brings in what the remotes have. */
export const PUSH_TOOL = agentTool(TasksKind.name, "push");
export const REFRESH_TOOL = agentTool(TasksKind.name, "refresh");

/** Push this, as the person? */
export const PushRequest = tasksPlugin.request("push", {
	version: 1,
	input: obj({ repos: arr(PushRepo), pulls: NewPulls }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("pushTitle"),
	describe: ({ repos }) => `Push ${repos.map(({ name, bookmark }) => `${name} (${bookmark})`).join(", ")}`,
	waiting: "Waiting for a person to allow the push",
});

/** The tool's installed name that asks for one of those servers. */
export const ASK_MCP_TOOL = agentTool(TasksKind.name, "ask-mcp-server");

/** Let this task, which has a user of its own, use this MCP server? */
export const McpRequest = tasksPlugin.request("mcp-server", {
	version: 1,
	input: McpAsked,
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("mcpTitle"),
	describe: ({ name }) =>
		`Let this task use all the tools of the MCP server ${JSON.stringify(name)}, which Pi runs as you`,
	waiting: "Waiting for a person to allow the MCP server",
});

/** The workers tool's installed name. */
export const START_WORKERS_TOOL = agentTool(TasksKind.name, "start-workers");

/** Start these workers? All of them, or none. */
export const StartWorkersRequest = tasksPlugin.request("start-workers", {
	// Version 2: a worker may have no `sources`.
	version: 2,
	input: obj({ why: str({ min: 1, max: 2000 }), workers: Workers }),
	answer: obj({ allow: bool() }),
	migrate: {
		input: (old) => old as { why: string; workers: WorkerInput[] },
		answer: (old) => old as { allow: boolean },
	},
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("workersTitle"),
	describe: ({ workers }) =>
		`Start ${workers.length} ${workers.length === 1 ? "worker" : "workers"}: ${workers.map(({ name }) => name).join(", ")}`,
	waiting: "Waiting for a person to allow the workers",
});

/** The finishing tool's installed name. */
export const FINISH_TOOL = agentTool(TasksKind.name, "finish");

/** Finish the session's own task, leaving behind what `report` says? */
export const FinishRequest = tasksPlugin.request("finish", {
	// Version 2: the report's files. A version 1 report has none, and stays answerable: finishing refuses whatever it
	// didn't show, such as ignored files, and the task then stays.
	version: 2,
	input: obj({ report: FinishReport }),
	answer: obj({ allow: bool() }),
	migrate: {
		input: (old) => old as { report: FinishReport },
		answer: (old) => old as { allow: boolean },
	},
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("finishTitle"),
	describe: ({ report }) =>
		blocks(report) ? "Finish this task and leave work behind" : "Finish this task: everything is pushed",
	waiting: "Waiting for a person to allow finishing",
});

/** A task's machine. The server makes it, in the task's session; its agents may not remove or move it. */
export const OwnUser = tasksPlugin.thing("own-user", {
	implements: Machine,
	version: 1,
	make: { atLeast: admin, for: "people" },
	input: obj({}),
	ticks: {},
	placeAtLeast: admin,
});
export type OwnUserId = IdOf<typeof OwnUser>;

/** Where a session's worker asks for its unit to be started, when it is gone (a reboot). */
export const OwnUserUnits = tasksPlugin.remote("own-user-units", {
	version: 1,
	params: { workspace: WorkspaceId, machine: str<OwnUserId>() },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { start: method(obj({})) },
});

/** Owners only: the tasks thing's id (`""` until it is made). */
export const TasksHome = tasksPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str() },
	methods: {},
});
