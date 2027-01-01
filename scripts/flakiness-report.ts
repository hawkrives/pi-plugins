// A test reporter that writes what ran as a Flakiness report, for flakiness.io to tell flaky tests from broken ones. It
// writes to the folder FLAKINESS_REPORT names, and nothing without one; CI uploads it in a job of its own. Their
// converter from JUnit can't read Node's: it stops at a test outside a `describe`.

import type { TestEvent } from "node:test/reporters";
import type { FlakinessReport as Format } from "@flakiness/flakiness-report";
import { GitWorktree, ReportUtils, writeReport } from "@flakiness/sdk";

/** What Node says of a test. Its types leave out the ids. */
type Said = {
	readonly name: string;
	readonly testId: number;
	/** 0: none. */
	readonly parentId: number;
	readonly file?: string;
	readonly entryFile?: string;
	readonly line?: number;
	readonly column?: number;
	readonly skip?: string | boolean;
	readonly todo?: string | boolean;
	readonly details: {
		readonly duration_ms: number;
		readonly type?: string;
		readonly error?: Error & { readonly failureType?: string; readonly cause?: unknown };
	};
};
type Ended = Said & { readonly passed: boolean; readonly at: number };

const TIMED_OUT = "testTimeoutFailure";

function outcome({ passed, skip, todo, details }: Ended): Format.TestStatus {
	// As `no-skips.ts` reads them: a reason, or true.
	if ([skip, todo].some((why) => why !== undefined && why !== false)) return "skipped";
	if (passed) return "passed";
	return details.error?.failureType === TIMED_OUT ? "timedOut" : "failed";
}

function attempt(test: Ended): Format.RunAttempt {
	const status = outcome(test);
	const { error, duration_ms: duration } = test.details;
	// Node wraps what the test threw.
	const thrown = error?.cause instanceof Error ? error.cause : error;
	return {
		status,
		expectedStatus: status === "skipped" ? "skipped" : "passed",
		startTimestamp: (test.at - duration) as Format.UnixTimestampMS,
		duration: duration as Format.DurationMS,
		...(thrown === undefined || status === "skipped"
			? {}
			: { errors: [{ message: thrown.message, ...(thrown.stack === undefined ? {} : { stack: thrown.stack }) }] }),
	};
}

/** The suites of `ended`, one for each file; `pathOf` gives a file's path in the repository. */
export function suitesOf(ended: readonly Ended[], pathOf: (file: string) => string): Format.Suite[] {
	const files = new Map<string, Ended[]>();
	for (const each of ended) {
		// Ids count from 1 in each file that Node starts.
		const file = each.entryFile ?? each.file;
		if (file === undefined) continue;
		const before = files.get(file);
		if (before === undefined) files.set(file, [each]);
		else before.push(each);
	}
	return [...files].map(([file, all]) => {
		const title = pathOf(file);
		const top: Format.Suite = { type: "file", title, suites: [], tests: [] };
		const located = (each: Ended) =>
			each.line === undefined || each.line < 1
				? {}
				: {
						location: {
							file: pathOf(each.file ?? file) as Format.GitFilePath,
							line: each.line as Format.Number1Based,
							column: (each.column ?? 1) as Format.Number1Based,
						},
					};
		const isSuite = (each: Ended) => each.details.type === "suite";
		const byId = new Map(all.map((each) => [each.testId, each]));
		const suites = new Map<number, Format.Suite>();
		for (const each of all) {
			if (isSuite(each))
				suites.set(each.testId, { type: "suite", title: each.name, ...located(each), suites: [], tests: [] });
		}
		/** The suite `each` is in, and the names of the tests between them: a report has no tests inside tests. */
		const home = (each: Ended): { suite: Format.Suite; within: string[] } => {
			const within: string[] = [];
			for (let up = byId.get(each.parentId); up !== undefined; up = byId.get(up.parentId)) {
				const suite = suites.get(up.testId);
				if (suite !== undefined) return { suite, within };
				within.unshift(up.name);
			}
			return { suite: top, within };
		};
		for (const each of all) {
			const { suite, within } = home(each);
			const own = suites.get(each.testId);
			if (own !== undefined) suite.suites!.push(own);
			else
				suite.tests!.push({
					title: [...within, each.name].join(" > "),
					...located(each),
					attempts: [attempt(each)],
				});
		}
		return top;
	});
}

export default async function* flakinessReport(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
	const startTimestamp = Date.now();
	const ended: Ended[] = [];
	for await (const { type, data } of events) {
		if (type !== "test:pass" && type !== "test:fail") continue;
		ended.push({ ...(data as unknown as Said), passed: type === "test:pass", at: Date.now() });
	}
	const folder = process.env.FLAKINESS_REPORT;
	if (folder === undefined || folder === "") return;
	const git = GitWorktree.initialize(process.cwd());
	if (!git.ok) throw new Error(git.error);
	const report: Format.Report = {
		category: "node-test",
		commitId: git.commitId,
		environments: [ReportUtils.createEnvironment({ name: "node" })],
		testRunner: { name: "node:test", version: process.versions.node },
		suites: suitesOf(ended, (file) => git.worktree.gitPath(file)),
		startTimestamp: startTimestamp as Format.UnixTimestampMS,
		duration: (Date.now() - startTimestamp) as Format.DurationMS,
	};
	await writeReport(ReportUtils.normalizeReport(report), [], folder);
	yield `Wrote ${ended.length} results for flakiness.io to ${folder}\n`;
}
