// The tasks of a Pi (one thing, seeded), the request an agent raises to add repositories, and the object that tells an
// owner's page where the tasks are.

import {
	admin,
	agentTool,
	arr,
	bool,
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
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { tasksPlugin } from "./plugin.ts";

export { messages };

const Path = str({ min: 1, max: 4096 });

/** A repository in a task: its folder's name there, the clone it comes from, the bookmark its work goes on. */
export const TaskRepo = obj({ name: str({ max: 100 }), source: Path, bookmark: str({ max: 200 }) });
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
});
export type Task = Static<typeof Task>;

/** A clone a task can use. */
export const FoundRepo = obj({ name: str(), path: Path });
export type FoundRepo = Static<typeof FoundRepo>;

export const Settings = obj({
	roots: arr(Path, { max: 20 }),
	folder: Path,
	bookmark: str({ min: 1, max: 100, pattern: "^[A-Za-z0-9._/{}-]*\\{task\\}[A-Za-z0-9._/{}-]*$" }),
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

/** A task an agent proposes: short enough that a person can read all of it. */
export const StartInput = obj({
	name: str({ min: 1, max: 200 }),
	prompt: str({ min: 1, max: 20_000 }),
	sources: Sources,
	/** Left out: the person's usual default. */
	model: opt(ModelChoice),
});
export type StartInput = Static<typeof StartInput>;

/** Past this many messages and notices without a person, a worker and its coordinator are paused. */
export const UNSEEN_MAX = 20;

/** A worker a coordinator proposes: a task of its own. */
export const WorkerInput = obj({
	name: str({ min: 1, max: 40 }),
	sources: Sources,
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

export const TasksApp = tasksPlugin.view("app");

export const TasksKind = tasksPlugin.thing("tasks", {
	version: 1,
	state: { tasks: arr(Task), settings: Settings },
	methods: {
		/** The clones on this device, under the settings' roots. */
		repos: method(obj({}), arr(FoundRepo)),
		/** Makes the task's folder with a workspace of each clone (there may be none), its session, and sends `prompt`. */
		create: method(
			obj({
				name: str({ min: 1, max: 200 }),
				prompt: str({ max: 100_000 }),
				sources: arr(Path, { max: 20 }),
				model: opt(ModelChoice),
			}),
			obj({ session: SessionId }),
		),
		/** As `create`, for the calling agents, once a person said yes to `request`: the task is that person's. */
		start: method(obj({ request: str(), task: StartInput }), obj({ session: SessionId })),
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
			gives: ["tasks", "settings", "repos", "create", "report", "finish", "configure", "place"],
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

/** Start this task? Version 2 (0.6.0 changed it, 0.6.1 says so): the input's `model`. */
export const StartRequest = tasksPlugin.request("start", {
	version: 2,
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
	describe: ({ name, sources, model }) =>
		`Start the task ${JSON.stringify(name)} in ${sources.join(", ")}, on ${model === undefined ? "your default model" : `${model.model} (thinking: ${model.thinking})`}`,
	waiting: "Waiting for a person to allow the task",
});

/** The workers tool's installed name. */
export const START_WORKERS_TOOL = agentTool(TasksKind.name, "start-workers");

/** Start these workers? All of them, or none. */
export const StartWorkersRequest = tasksPlugin.request("start-workers", {
	version: 1,
	input: obj({ why: str({ min: 1, max: 2000 }), workers: Workers }),
	answer: obj({ allow: bool() }),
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

/** Owners only: the tasks thing's id (`""` until it is made). */
export const TasksHome = tasksPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str() },
	methods: {},
});
