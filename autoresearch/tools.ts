// The agents' tools: start an experiment, measure a change, look at it all, finish.

import { type Context, described, int, num, obj, oneOf, opt, str, uuidv7 } from "@earendil-works/pi-roam/v1";
import { chord, type DocumentReader, type ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DEFAULT_MINUTES,
	DEFAULT_RUNS,
	Experiment,
	FINISH_TOOL,
	MOST_RUNS,
	RUN_TOOL,
	type Run,
	START_TOOL,
	STATUS_TOOL,
} from "./contract.ts";
import { add, begin, ExperimentsDoc, end, runsLeft, type Stored, shown } from "./experiments.ts";
import { bestOf, gainOverNoise, judge, type Result } from "./judge.ts";
import { measure, programsOn } from "./machine.ts";
import { percent, withUnit } from "./numbers.ts";
import { autoresearchPlugin } from "./plugin.ts";
import { repositoryAt } from "./vcs.ts";
import { NONE, pausedNote } from "./words.ts";

const TEXT = 1000;
const line = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const latest = async (documents: DocumentReader, context: Context) =>
	(await documents.snapshot(ExperimentsDoc, context))?.experiments.at(-1);

const RunAnswer = obj({
	run: described(int(), "Its number."),
	result: oneOf("kept", "discarded", "failed"),
	value: opt(num()),
	best: described(num(), "What the next run has to beat."),
	sinceBaseline: described(str(), "How far the best is from the baseline."),
	overNoise: opt(
		described(num(), "How many times the noise between runs the gain so far is. Below 2, it may be chance."),
	),
	commit: described(str(), "The commit of a kept change, or the one a change that wasn't kept is recorded in."),
	bringBack: opt(described(str(), "The command that brings a change that wasn't kept back.")),
	problem: opt(str()),
	output: described(str(), "The end of what the script printed."),
	runsLeft: int(),
	next: str(),
});

export function autoresearchTools() {
	/** Two runs at once would measure each other, and mix their changes. */
	let busy = false;
	const alone = async <T>(work: () => Promise<T>): Promise<T> => {
		if (busy) throw new Error("A run is still being measured. Measure one change at a time.");
		busy = true;
		try {
			return await work();
		} finally {
			busy = false;
		}
	};

	/** The agent's machine. These tools run a shell, so they are of no use where the agent is given none. */
	const machine = (api: { readonly env: ExecutionEnv | undefined } & Pick<Api, "registry">): ExecutionEnv => {
		if (!api.registry.tools().some(({ tool }) => tool.name === "bash"))
			throw new Error("You have no `bash` here, and an experiment runs a shell script. Tell the person.");
		if (api.env === undefined) throw new Error("An experiment needs a machine, and you work on none");
		return api.env;
	};

	return [
		defineTool({
			name: START_TOOL,
			scope: "main",
			description:
				"Starts an experiment in the repository you work in: measures the code as it is, for the others to beat. Commit " +
				"everything first. If the script fails or prints no metric, nothing is started and you get its output.",
			parameters: obj({
				goal: described(str({ min: 1, max: TEXT }), "What is to improve, in one sentence."),
				metric: described(str({ min: 1, max: 60 }), "The number's name, as the script prints it: no spaces."),
				unit: opt(described(str({ max: 20 }), 'Such as "s" or "KB".')),
				better: oneOf("lower", "higher"),
				script: described(
					str({ min: 1, max: 20_000 }),
					"Run with bash in your folder, for every run. It prints `METRIC <metric>=<number>` on a line of its own, and " +
						"fails if the code is broken. What it leaves behind is removed, unless ignored.",
				),
				minutes: opt(
					described(num({ min: 0.01, max: 180 }), `The longest it may take (default ${DEFAULT_MINUTES}).`),
				),
				maxRuns: opt(
					described(int({ min: 1, max: MOST_RUNS }), `How many changes to try at most (default ${DEFAULT_RUNS}).`),
				),
				minGain: opt(
					described(
						num({ min: 0, max: 100 }),
						"A change is kept only if it beats the best so far by this many percent (default 0). Set it to what the " +
							"number varies by on its own.",
					),
				),
			}),
			structuredOutputSchema: obj({
				baseline: num(),
				branch: opt(str()),
				runsLeft: int(),
				output: str(),
				next: str(),
			}),
			execute: (args, api, context) =>
				alone(async () => {
					const env = machine(api);
					const metric = args.metric.trim();
					if (/[\s=]/.test(metric)) throw new Error("The metric's name can't have spaces or `=`");
					const before = await latest(api, context);
					if (before?.state === "paused") {
						throw new Error(
							`${pausedNote(before)} If the person asked you for a different experiment, call \`${FINISH_TOOL}\` first.`,
						);
					}
					const repository = await repositoryAt(programsOn(env, context));
					await repository.checkClean();
					const given = {
						metric,
						script: args.script,
						minutes: args.minutes ?? DEFAULT_MINUTES,
						folder: env.cwd,
					};
					const measured = await measure(env, given, api.now, context);
					if ((await repository.record("autoresearch: what the script left behind")) !== undefined)
						await repository.undo();
					if (measured.value === undefined)
						throw new Error(
							`Nothing was started. ${measured.problem}. Its output ends with:\n${measured.output}`,
						);
					const branch = (await repository.begin(args.goal)) ?? "";
					const baseline: Run = {
						at: api.now(),
						seconds: measured.seconds,
						value: measured.value,
						result: "baseline",
						what: "",
						why: "",
						learned: "",
						commit: "",
						problem: "",
					};
					const left = await api.commit(async (tx) => {
						const doc = await tx.doc(ExperimentsDoc);
						const last = doc.experiments.at(-1);
						const replaces = last !== undefined && last.state !== "finished";
						const asked = args.maxRuns ?? DEFAULT_RUNS;
						const maxRuns = replaces ? runsLeft(last) : asked;
						const experiment: Stored = {
							...given,
							id: uuidv7(),
							goal: line(args.goal),
							unit: args.unit?.trim() ?? "",
							better: args.better,
							maxRuns,
							minGain: args.minGain ?? 0,
							root: repository.root,
							branch,
							startedAt: api.now(),
							replaces,
							// One that was paused while this was measured stays so.
							state: last?.state === "paused" ? "paused" : "running",
							reason: last?.state === "paused" ? last.reason : "",
							note: last?.state === "paused" ? last.note : "",
							runs: [baseline],
							conversation: api.conversationId,
							resumedAt: 0,
							seen: 0,
							quiet: 0,
						};
						begin(doc, experiment);
						return maxRuns;
					}, context);
					await chord(
						async (ctx) =>
							(await ctx.get(Shows, {})).showPart({ part: autoresearchPlugin.id("pane"), value: "" }, ctx),
						context,
					);
					return answered({
						baseline: measured.value,
						...(branch === "" ? {} : { branch }),
						runsLeft: left,
						output: measured.output,
						next: `Make the first change, then call \`${RUN_TOOL}\`.`,
					});
				}),
		}),
		defineTool({
			name: RUN_TOOL,
			scope: "main",
			description:
				"Measures the change you made since the last kept one, then commits it if it is better, or undoes it if it isn't. " +
				"Takes as long as the script.",
			parameters: obj({
				what: described(str({ min: 1, max: 200 }), "What the change is, in one line: the commit's subject."),
				why: opt(described(str({ max: TEXT }), "Why it should help.")),
				learned: opt(described(str({ max: TEXT }), "What the run before this one taught you.")),
			}),
			structuredOutputSchema: RunAnswer,
			execute: (args, api, context) =>
				alone(async () => {
					const env = machine(api);
					const experiment = await latest(api, context);
					if (experiment === undefined || experiment.state === "finished") throw new Error(NONE);
					if (experiment.state === "paused") throw new Error(pausedNote(experiment));
					const repository = await repositoryAt(programsOn(env, context));
					if (repository.root !== experiment.root)
						throw new Error(`The experiment is in ${experiment.root}, and you work in ${repository.root} now`);
					const number = experiment.runs.length;
					const what = line(args.what);
					const attempt = await repository.record(`autoresearch: run ${number}: ${what}`);
					if (attempt === undefined) throw new Error("Nothing changed since the last kept code. Change it first.");

					const measured = await measure(env, experiment, api.now, context);
					const { value } = measured;
					let { problem } = measured;
					let commit = attempt;
					const best = bestOf(experiment.runs);
					let result: Exclude<Result, "baseline"> =
						value === undefined ? "failed" : judge(value, best, experiment);
					if (result === "kept") {
						try {
							commit = await repository.keep(attempt, commitMessage(experiment, number, what, args.why, value!));
						} catch (error) {
							context.abortSignal?.throwIfAborted();
							result = "failed";
							problem = error instanceof Error ? error.message : String(error);
						}
					}
					if (result !== "kept") await repository.undo();

					const now = await api.commit(async (tx) => {
						const stored = (await tx.doc(ExperimentsDoc)).experiments.find(({ id }) => id === experiment.id)!;
						const last = stored.runs.at(-1)!;
						if (args.learned !== undefined && last.result !== "baseline") last.learned = args.learned.trim();
						add(stored, {
							at: api.now(),
							seconds: measured.seconds,
							value: value ?? null,
							result,
							what,
							why: args.why?.trim() ?? "",
							learned: "",
							commit,
							problem: problem.slice(0, TEXT),
						});
						return shown(stored);
					}, context);
					const noise = gainOverNoise(now.runs);
					const baseline = now.runs[0]!.value!;
					return answered({
						run: number,
						result,
						...(value === undefined ? {} : { value }),
						best: bestOf(now.runs),
						sinceBaseline: percent(baseline, bestOf(now.runs)),
						...(noise === undefined ? {} : { overNoise: Number(noise.toFixed(1)) }),
						commit,
						...(result === "kept" ? {} : { bringBack: repository.bringBack(attempt) }),
						...(problem === "" ? {} : { problem }),
						output: measured.output,
						runsLeft: runsLeft(now),
						next: now.state === "running" ? "Go on with the next change." : pausedNote(now),
					});
				}),
		}),
		defineTool({
			name: STATUS_TOOL,
			scope: "main",
			description: "The session's last experiment: its goal, script, state and every run.",
			parameters: obj({}),
			structuredOutputSchema: Experiment,
			replay: "safe",
			execute: async (_args, api, context) => {
				const experiment = await latest(api, context);
				if (experiment === undefined) throw new Error(NONE);
				return answered(shown(experiment));
			},
		}),
		defineTool({
			name: FINISH_TOOL,
			scope: "main",
			description: "Ends the experiment. Then tell the person what worked, by how much, and what didn't.",
			parameters: obj({ reason: described(str({ min: 1, max: TEXT }), "Why it ends here, for the person.") }),
			structuredOutputSchema: obj({ kept: int(), sinceBaseline: str() }),
			execute: async ({ reason }, api, context) =>
				answered(
					await api.commit(async (tx) => {
						const experiment = (await tx.doc(ExperimentsDoc)).experiments.at(-1);
						if (experiment === undefined || experiment.state === "finished") throw new Error(NONE);
						end(experiment, "done", reason.trim());
						const { runs } = experiment;
						return {
							kept: runs.filter(({ result }) => result === "kept").length,
							sinceBaseline: percent(runs[0]!.value!, bestOf(runs)),
						};
					}, context),
				),
		}),
	];
}

type Api = Parameters<Parameters<typeof defineTool>[0]["execute"]>[1];

function commitMessage(
	{ goal, metric, unit, runs }: Experiment,
	number: number,
	what: string,
	why: string | undefined,
	value: number,
): string {
	const best = bestOf(runs);
	return [
		what,
		...(why === undefined || why.trim() === "" ? [] : [why.trim()]),
		`${metric}: ${withUnit(best, unit)} to ${withUnit(value, unit)} (${percent(best, value)}), ` +
			`${percent(runs[0]!.value!, value)} since the start.\nAutoresearch run ${number}: ${goal}`,
	].join("\n\n");
}
