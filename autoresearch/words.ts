// What the agents read.

import { type Experiment, FINISH_TOOL, RUN_TOOL, type Run, START_TOOL, STATUS_TOOL } from "./contract.ts";
import { runsLeft } from "./experiments.ts";
import { bestOf, change, STREAK } from "./judge.ts";

/** So many of the last runs are told with each message to go on. */
const TOLD_RUNS = 5;

export const DESCRIPTION =
	"Autoresearch: improve one number by experiment when a person asks for it: try a change, measure it, keep or undo " +
	"it, and go on to the next by yourself.";

export const INSTRUCTIONS = `
Only when a person asks you to improve something that a script can measure, such as a run time or a size.

1. Read enough of the code to know what matters. Write a shell script that runs the work and prints \`METRIC <name>=<number>\` on a line of its own. Let it fail (\`set -e\`) when a test or a type check does. If the work is quick or its time varies, run it several times and print the median.
2. Commit what the script needs, then call \`start\`. It measures the code as it is: the baseline. If the person named how many runs, give \`maxRuns\`.
3. Make one change, then call \`run\`. The plugin measures it, commits it if it is better, and undoes it if not. Don't commit, undo or reset in the repository yourself while the experiment runs.
4. Go on with the next change at once. Ending your turn is fine too: you are told to go on. Don't ask the person whether to.

- Look for real improvements, not for what only pleases the script. Never change what it measures, or the tests, to get a better number.
- Give \`run\` what the last run taught you in \`learned\`: after a compaction that is all you have. \`status\` has everything.
- A change that wasn't kept can be brought back with the command in its result, to mend it.
- Need another script, metric or goal? Call \`start\` again: it begins with a new baseline, and with the runs that were left.
- Out of ideas? Call \`finish\` and tell the person what worked, by how much, and what didn't.
- Is it paused? Only a person resumes it. Tell them how it stands and end your turn.`.trim();

export const withUnit = (value: number, unit: string) => {
	const shown = Number(value.toPrecision(6));
	return unit === "" ? `${shown}` : `${shown} ${unit}`;
};

export function percent(from: number, to: number): string {
	const by = change(from, to);
	return by === undefined ? "" : `${by > 0 ? "+" : ""}${Number(by.toFixed(1))}%`;
}

export const WHY: Readonly<Record<Experiment["reason"], string>> = {
	"": "",
	limit: "it has had all its runs",
	streak: `${STREAK} runs in a row were not kept`,
	quiet: "two turns in a row had no run",
	person: "a person paused it",
	stopped: "a person stopped you",
	failed: "your turn failed",
	done: "you finished it",
	replaced: "another one took its place",
};

/** What a paused or finished experiment asks of the agent. */
export const pausedNote = (experiment: Experiment) =>
	`The experiment is paused: ${WHY[experiment.reason]}. Only a person resumes it, in the Autoresearch pane. Tell them ` +
	"how it stands, and end your turn.";

function runLine(experiment: Experiment, run: Run, n: number): string {
	const value = run.value === null ? "" : ` ${withUnit(run.value, experiment.unit)}`;
	const learned = run.learned === "" ? "" : ` (learned: ${run.learned})`;
	const problem = run.problem === "" ? "" : ` [${run.problem}]`;
	return `- ${n} ${run.result}${value}: ${run.what}${problem}${learned}`;
}

export function goOnText(experiment: Experiment): string {
	const { goal, metric, unit, runs, better } = experiment;
	const baseline = runs[0]!.value!;
	const best = bestOf(runs);
	const last = runs
		.map((run, n) => runLine(experiment, run, n))
		.slice(1)
		.slice(-TOLD_RUNS);
	return [
		`Go on with the experiment: ${goal}`,
		`${metric} (${better} is better): baseline ${withUnit(baseline, unit)}, best ${withUnit(best, unit)}` +
			`${best === baseline ? "" : ` (${percent(baseline, best)})`}. Runs: ${runs.length - 1} done, ${runsLeft(experiment)} left.`,
		...(last.length === 0 ? [] : ["The last runs:", ...last]),
		`Make the next change, then call \`${RUN_TOOL}\`. \`${STATUS_TOOL}\` has the script and every run. Out of ideas? ` +
			`\`${FINISH_TOOL}\`.`,
	].join("\n");
}

export const NONE = `No experiment has been started in this session. Start one with \`${START_TOOL}\`.`;
