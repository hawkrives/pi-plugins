// How a run is measured and judged. It follows pi-autoresearch by Tobi Lutke and David Cortés (MIT, `LICENSE`).

export type Result = "baseline" | "kept" | "discarded" | "failed";
export type Better = "lower" | "higher";

/** So many runs in a row that weren't kept end the loop. */
export const STREAK = 10;

/** The most of an unfinished line that is remembered: a metric's line is short. */
const LINE_MAX = 1000;
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;

/** Finds the metric in a script's output as it comes: the last line `METRIC <name>=<number>`. */
export function metricReader(name: string) {
	const start = `METRIC ${name}=`;
	let found: number | undefined;
	let rest = "";
	const look = (line: string) => {
		const text = line.trimEnd();
		if (!text.startsWith(start)) return;
		const value = text.slice(start.length);
		if (NUMBER.test(value) && Number.isFinite(Number(value))) found = Number(value);
	};
	return {
		add(text: string) {
			const lines = (rest + text).split("\n");
			rest = lines.pop()!.slice(0, LINE_MAX);
			for (const line of lines) look(line);
		},
		/** Call it once the output has ended: its last line may lack a line break. */
		value(): number | undefined {
			look(rest);
			return found;
		},
	};
}

/** Whether `value` beats `best` by at least `minGain` percent of it. */
export function judge(
	value: number,
	best: number,
	{ better, minGain }: { readonly better: Better; readonly minGain: number },
): "kept" | "discarded" {
	const gain = better === "lower" ? best - value : value - best;
	return gain > 0 && gain * 100 >= minGain * Math.abs(best) ? "kept" : "discarded";
}

/** By how many percent `to` differs from `from`; none from zero. */
export const change = (from: number, to: number): number | undefined =>
	from === 0 ? undefined : ((to - from) / Math.abs(from)) * 100;

type Measured = { readonly value: number | null; readonly result: Result };

const standing = (run: Measured) => run.result === "baseline" || run.result === "kept";

/** What the next run has to beat: each kept run beat the one before it. */
export const bestOf = (runs: readonly Measured[]): number => runs.findLast(standing)!.value!;

function median(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * How many times the noise the gain since the baseline is. The noise is the smaller of two measures of how much the runs
 * differ: from their median, and each from the one before. None for fewer than three measured runs, without a gain, or
 * without noise.
 */
export function gainOverNoise(runs: readonly Measured[]): number | undefined {
	const values = runs.flatMap(({ value }) => value ?? []);
	if (values.length < 3) return undefined;
	const gain = Math.abs(bestOf(runs) - values[0]!);
	const middle = median(values);
	const steps = values.slice(1).flatMap((value, n) => Math.abs(value - values[n]!) || []);
	const noises = [median(values.map((value) => Math.abs(value - middle))), steps.length === 0 ? 0 : median(steps)];
	const noise = Math.min(...noises.filter((each) => each > 0));
	return gain === 0 || noise === Number.POSITIVE_INFINITY ? undefined : gain / noise;
}

/** Why no further run may follow `runs`, if so. The baseline doesn't count; `resumedAt`: the runs there were by then. */
export function whyStop(
	runs: readonly { readonly result: Result }[],
	{ maxRuns, resumedAt }: { readonly maxRuns: number; readonly resumedAt: number },
): "limit" | "streak" | undefined {
	if (runs.length - 1 >= maxRuns) return "limit";
	const last = runs.slice(Math.max(1, resumedAt)).slice(-STREAK);
	return last.length === STREAK && last.every(({ result }) => result !== "kept") ? "streak" : undefined;
}
