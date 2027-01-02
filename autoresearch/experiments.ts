// The session's experiments as they are stored, and what may become of one.

import { type ConversationId, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import type { Experiment, Run } from "./contract.ts";
import { whyStop } from "./judge.ts";
import { autoresearchPlugin } from "./plugin.ts";

export type Stored = Experiment & {
	/** The conversation that runs it, which is told to go on. */
	conversation: ConversationId;
	/** How many runs there were when it was started or resumed last. */
	resumedAt: number;
	/** How many runs there were at the end of the agent's last turn. */
	seen: number;
	/** How many of the agent's last turns had no run. */
	quiet: number;
};

/** So many of the agent's turns in a row without a run end the loop: it only talks. */
const QUIET_TURNS = 2;
/** More than this many experiments are not kept with a session. */
const KEPT = 20;

export const ExperimentsDoc = defineDoc<{ experiments: Stored[] }>({
	kind: autoresearchPlugin.id("experiments"),
	version: 1,
	scope: "session",
	initial: () => ({ experiments: [] }),
	// Changed once per run.
	checkpointWhen: () => true,
});

type Doc = { experiments: Stored[] };

export function begin(doc: Doc, experiment: Stored): void {
	const before = doc.experiments.at(-1);
	if (before !== undefined && before.state !== "finished") end(before, "replaced", "");
	doc.experiments.push(experiment);
	if (doc.experiments.length > KEPT) doc.experiments.splice(0, doc.experiments.length - KEPT);
}

export function pause(experiment: Stored, reason: Experiment["reason"], note = ""): void {
	if (experiment.state !== "running") return;
	experiment.state = "paused";
	experiment.reason = reason;
	experiment.note = note;
}

export function end(experiment: Stored, reason: "done" | "replaced", note: string): void {
	experiment.state = "finished";
	experiment.reason = reason;
	experiment.note = note;
}

/** Takes a run in, and pauses the experiment if none may follow. */
export function add(experiment: Stored, run: Run): void {
	experiment.runs.push(run);
	const why = whyStop(experiment.runs, experiment);
	if (why !== undefined) pause(experiment, why);
}

export const runsLeft = ({ runs, maxRuns }: Experiment): number => Math.max(0, maxRuns - (runs.length - 1));

export function resume(experiment: Stored, more: number): void {
	experiment.maxRuns += more;
	experiment.state = "running";
	experiment.reason = "";
	experiment.note = "";
	experiment.resumedAt = experiment.runs.length;
	experiment.seen = experiment.runs.length;
	experiment.quiet = 0;
}

/** Takes in that the agent ended a turn, and answers whether it is to go on. */
export function goesOn(experiment: Stored): boolean {
	if (experiment.state !== "running") return false;
	experiment.quiet = experiment.runs.length > experiment.seen ? 0 : experiment.quiet + 1;
	experiment.seen = experiment.runs.length;
	if (experiment.quiet >= QUIET_TURNS) pause(experiment, "quiet");
	return experiment.state === "running";
}

/** What the page and the agent are given of a stored experiment: a copy, as the stored one ends with its commit. */
export function shown({ conversation: _, resumedAt: __, seen: ___, quiet: ____, ...experiment }: Stored): Experiment {
	return { ...experiment, runs: experiment.runs.map((run) => ({ ...run })) };
}
