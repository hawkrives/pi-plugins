// What needs no machine: asking again, the times of the check-ins, and reading a report.

import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandsDoc } from "../commands.ts";
import { insist } from "../machine.ts";
import { readReport } from "../shell.ts";
import { gap } from "../watcher.ts";
import { duration } from "../words.ts";

test("asks again until the machine answers", async () => {
	const failures: unknown[] = [];
	let asked = 0;
	await new Promise<void>((answered) =>
		insist(
			async () => {
				asked += 1;
				if (asked < 3) throw new Error(`no connection ${asked}`);
				answered();
			},
			(error) => failures.push(error),
			1,
		),
	);
	assert.equal(asked, 3);
	assert.deepEqual(failures.map(String), ["Error: no connection 1"], "a lasting failure is reported once");
});

test("doesn't ask again once it is called off", async () => {
	let asked = 0;
	const callOff = insist(
		async () => {
			asked += 1;
			throw new Error("no connection");
		},
		() => {},
		1,
	);
	callOff();
	await new Promise((done) => setTimeout(done, 20));
	assert.equal(asked, 1);
});

test("check-ins come twice as late each time, up to six times the first", () => {
	const first = gap(0);
	assert.deepEqual(
		[1, 2, 3, 9].map((index) => gap(index) / first),
		[2, 4, 6, 6],
	);
});

test("reads a report, and refuses what is none", () => {
	assert.deepEqual(readReport("ended 3\n5 7\nhi\nyou\n"), {
		state: "ended",
		exitCode: 3,
		quietSeconds: 5,
		cut: false,
		output: "hi\nyou\n",
	});
	assert.equal(readReport(`running\n0 5000\n${"x".repeat(2000)}`).cut, true);
	assert.deepEqual(readReport("lost\n0 0\n"), { state: "lost", quietSeconds: 0, cut: false, output: "" });
	assert.throws(() => readReport(""), /gave no report/);
});

test("says a time in its two largest units", () => {
	assert.deepEqual([4_000, 119_000, 150_000, 600_000, 7_170_000, 7_200_000, 9_000_000].map(duration), [
		"4 s",
		"1 min 59 s",
		"2 min 30 s",
		"10 min",
		"1 h 59 min",
		"2 h",
		"2 h 30 min",
	]);
});

test("commands kept by 0.1.0 have no wait, and nobody was told of their end", () => {
	const old = { id: "7", key: "s-7", command: "make", folder: "/", checkIns: false, stopping: false };
	assert.deepEqual(CommandsDoc.definition.migrate!({ commands: { 7: old } } as never, 1), {
		commands: { 7: { ...old, waits: [], told: false } },
	});
});
