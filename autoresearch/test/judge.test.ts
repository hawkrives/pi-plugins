import assert from "node:assert/strict";
import { test } from "node:test";
import { bestOf, gainOverNoise, judge, metricReader, whyStop } from "../judge.ts";
import { change, percent, withUnit } from "../numbers.ts";

const read = (name: string, ...chunks: string[]) => {
	const reader = metricReader(name);
	for (const chunk of chunks) reader.add(chunk);
	return reader.value();
};

test("the last line for the metric counts, however the output is cut into pieces", () => {
	assert.equal(read("seconds", "METRIC seconds=12.5\n"), 12.5);
	assert.equal(read("seconds", "noise METR", "IC\nMETRIC sec", "onds=3\r\nMETRIC other=9\nMETRIC seconds=-2e1"), -20);
	assert.equal(read("a.b", "METRIC axb=1\n"), undefined);
});

test("what is no plain number, or isn't a line of its own, doesn't count", () => {
	for (const line of [
		"METRIC s=fast",
		"METRIC s=NaN",
		"METRIC s=Infinity",
		"METRIC s=",
		"x METRIC s=1",
		"METRIC s=0x10",
	])
		assert.equal(read("s", `${line}\n`), undefined, line);
});

test("a very long line doesn't pile up, and the line after it still counts", () => {
	assert.equal(read("s", "x".repeat(300_000), "x\nMETRIC s=4\n"), 4);
});

test("a run is kept only when it is better by the smallest gain", () => {
	assert.equal(judge(9, 10, { better: "lower", minGain: 0 }), "kept");
	assert.equal(judge(10, 10, { better: "lower", minGain: 0 }), "discarded");
	assert.equal(judge(11, 10, { better: "lower", minGain: 0 }), "discarded");
	assert.equal(judge(11, 10, { better: "higher", minGain: 0 }), "kept");
	assert.equal(judge(9.6, 10, { better: "lower", minGain: 5 }), "discarded");
	assert.equal(judge(9.5, 10, { better: "lower", minGain: 5 }), "kept");
	assert.equal(judge(-11, -10, { better: "lower", minGain: 5 }), "kept");
	// Nothing is a share of zero: any gain counts.
	assert.equal(judge(1, 0, { better: "higher", minGain: 5 }), "kept");
});

test("the change is in percent of the start, and up is up", () => {
	assert.equal(change(10, 8), -20);
	assert.equal(change(-10, -8), 20);
	assert.equal(change(0, 8), undefined);
	assert.deepEqual([percent(3, 4), percent(4, 3), percent(0, 1)], ["+33.3%", "-25%", ""]);
	assert.deepEqual([withUnit(1 / 3, "s"), withUnit(1234567, "")], ["0.333333 s", "1234570"]);
});

const measured = (...values: [number, "baseline" | "kept" | "discarded"][]) =>
	values.map(([value, result]) => ({ value, result }));

test("the best is the last kept run", () => {
	assert.equal(bestOf(measured([10, "baseline"], [8, "kept"], [7.9, "discarded"])), 8);
});

test("the gain is told against the noise from three measured runs on", () => {
	assert.equal(gainOverNoise(measured([10, "baseline"], [8, "kept"])), undefined);
	// Steps of 2, 1 and 1 (median 1); deviations from the median 8.5: 1.5, 0.5, 0.5, 0.5 (median 0.5).
	assert.equal(gainOverNoise(measured([10, "baseline"], [8, "kept"], [9, "discarded"], [8, "discarded"])), 4);
	// Nothing gained, or no noise to hold it against.
	assert.equal(gainOverNoise(measured([10, "baseline"], [11, "discarded"], [12, "discarded"])), undefined);
	assert.equal(gainOverNoise(measured([10, "baseline"], [10, "discarded"], [10, "discarded"])), undefined);
});

test("runs that failed have no part in the noise", () => {
	const runs = [...measured([10, "baseline"], [8, "kept"]), { value: null, result: "failed" as const }];
	assert.equal(gainOverNoise(runs), undefined);
});

test("the loop stops at its limit, and after ten runs in a row that weren't kept", () => {
	const runs = (kept: number, lost: number) => [
		{ result: "baseline" as const },
		...Array.from({ length: kept }, () => ({ result: "kept" as const })),
		...Array.from({ length: lost }, (_, n) => ({
			result: n % 2 === 0 ? ("failed" as const) : ("discarded" as const),
		})),
	];
	assert.equal(whyStop(runs(2, 9), { maxRuns: 12, resumedAt: 0 }), undefined);
	assert.equal(whyStop(runs(2, 9), { maxRuns: 11, resumedAt: 0 }), "limit");
	assert.equal(whyStop(runs(2, 10), { maxRuns: 30, resumedAt: 0 }), "streak");
	// Resumed after such a row, it gets ten more.
	assert.equal(whyStop(runs(2, 11), { maxRuns: 30, resumedAt: 12 }), undefined);
});
