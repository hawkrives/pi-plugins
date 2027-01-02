// A session's experiments, as the page follows them, and the switches of the agents' tools.

import {
	agentTool,
	arr,
	bool,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { autoresearchPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SWITCHES = ["start", "run", "status", "finish"] as const;

export const AutoresearchToolsKind = autoresearchPlugin.thing("tools", toolSwitches(SWITCHES, "Autoresearch"));

export const START_TOOL = agentTool(AutoresearchToolsKind.name, "start");
export const RUN_TOOL = agentTool(AutoresearchToolsKind.name, "run");
export const STATUS_TOOL = agentTool(AutoresearchToolsKind.name, "status");
export const FINISH_TOOL = agentTool(AutoresearchToolsKind.name, "finish");

export const DEFAULT_RUNS = 30;
export const MOST_RUNS = 200;
export const DEFAULT_MINUTES = 10;

export const Run = obj({
	/** When it ended, in epoch ms. */
	at: int(),
	/** How long the script took. */
	seconds: num(),
	value: union([num(), nul()]),
	result: oneOf("baseline", "kept", "discarded", "failed"),
	what: str(),
	why: str(),
	/** What the agent took from it, which it says with the run after. */
	learned: str(),
	/** The commit of a kept change, or the one that a change which wasn't kept is recorded in. */
	commit: str(),
	/** Why it failed; else `""`. */
	problem: str(),
});
export type Run = Static<typeof Run>;

export const Experiment = obj({
	id: str(),
	goal: str(),
	metric: str(),
	unit: str(),
	better: oneOf("lower", "higher"),
	script: str(),
	/** The longest the script may take. */
	minutes: num(),
	/** How many runs may follow the baseline. */
	maxRuns: int(),
	/** By how many percent a change has to beat the best so far. */
	minGain: num(),
	/** The top folder of the repository it changes. */
	root: str(),
	/** Where the script runs. */
	folder: str(),
	/** The git branch its commits are on; `""` with jj. */
	branch: str(),
	startedAt: int(),
	/** Whether the agent began it in place of one under way: with another script, metric or goal. */
	replaces: bool(),
	state: oneOf("running", "paused", "finished"),
	/**
	 * Why it is paused or finished. `limit`: no runs left; `streak`: too many in a row weren't kept; `quiet`: the agent
	 * ended its turns without a run; `person`: one paused it; `stopped`: one stopped the agent; `failed`: the agent's
	 * turn failed; `done`: the agent finished it; `replaced`: by the experiment after it.
	 */
	reason: oneOf("", "limit", "streak", "quiet", "person", "stopped", "failed", "done", "replaced"),
	/** Who paused it, what failed, or what the agent says at the end. */
	note: str(),
	/** The first is the baseline. */
	runs: arr(Run),
});
export type Experiment = Static<typeof Experiment>;

/** The experiments of a session, the newest last. Whoever may send to its agent may pause and resume them. */
export const Autoresearch = autoresearchPlugin.remote("session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	/** None until they are read. */
	state: { experiments: union([arr(Experiment), nul()]) },
	methods: {
		/** No further run begins; one under way is still measured. */
		pause: method(obj({ id: str() })),
		/** Tells the agent to go on, with `more` runs than it had. */
		resume: method(obj({ id: str(), more: int({ min: 0, max: MOST_RUNS }) })),
	},
	ticks: {
		read: { gives: ["experiments"] },
		send: { gives: ["pause", "resume"] },
	},
});
