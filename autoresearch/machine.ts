// Runs programs where the agent works.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { metricReader } from "./judge.ts";
import type { Program } from "./vcs.ts";

/** As a shell says that there is no such program. */
const NOT_FOUND = 127;
/** So much of the end of a script's output is kept. */
const TAIL = 4000;

export const programsOn =
	(env: ExecutionEnv, context: Context): Program =>
	async (command, cwd) => {
		let out = "";
		let err = "";
		const ran = await env.exec(
			command,
			{
				...(cwd === undefined ? {} : { cwd }),
				onOutput: (text, _context, { stream }) => {
					if (stream === "stdout") out += text;
					else err += text;
				},
			},
			context,
		);
		if (ran.ok) return { code: ran.value.exitCode, out, err };
		if (ran.error.code === "spawn_error") return { code: NOT_FOUND, out, err: ran.error.message };
		throw ran.error;
	};

export type Measured = {
	readonly value: number | undefined;
	/** Why there is no value; else `""`. */
	readonly problem: string;
	readonly seconds: number;
	/** The end of what the script printed. */
	readonly output: string;
};

type Measure = {
	readonly script: string;
	readonly metric: string;
	readonly folder: string;
	readonly minutes: number;
};

/** Runs the script and reads the metric from what it prints. Rejects only when the run is called off. */
export async function measure(
	env: ExecutionEnv,
	{ script, metric, folder, minutes }: Measure,
	now: () => number,
	context: Context,
): Promise<Measured> {
	const reader = metricReader(metric);
	let output = "";
	const begun = now();
	const ran = await env.exec(
		["bash", "-c", script],
		{
			cwd: folder,
			timeout: minutes * 60,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") reader.add(text);
				output = (output + text).slice(-TAIL);
			},
		},
		context,
	);
	const seconds = Math.max(0, now() - begun) / 1000;
	const failed = (problem: string): Measured => ({ value: undefined, problem, seconds, output });
	if (!ran.ok) {
		context.abortSignal?.throwIfAborted();
		if (ran.error.code === "timeout") return failed(`The script took longer than ${minutes} minutes`);
		throw ran.error;
	}
	if (ran.value.exitCode !== 0) return failed(`The script failed with exit code ${ran.value.exitCode}`);
	const value = reader.value();
	return value === undefined
		? failed(`The script printed no line \`METRIC ${metric}=<number>\``)
		: { value, problem: "", seconds, output };
}
