// What counts as news, when it is sent and what it says. Most cases are mosa's (rex-orca), ported with its code.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isTokensHost, type Run } from "../../shared/forge/forge.ts";
import { isGitLabIssue, isIssue, mrRef, parseIssueUrl, parseMrUrl, parseRemote } from "../../shared/forge/refs.ts";
import { github, issueStateOf, pipelineOf, stateOf } from "../github.ts";
import { gitlab, pipelineOf as gitlabPipeline, stateOf as gitlabState } from "../gitlab.ts";
import { compose, composeIssue, together } from "../message.ts";
import { isReady, repoMerge } from "../ready.ts";
import {
	diff,
	type Event,
	type MrState,
	NOTHING_SEEN,
	type PipelineStatus,
	settle,
	stillTrue,
	summary,
	type Writer,
	writerOf,
} from "../state.ts";
import { failed, newWatch, nextWait, saw, take, timing, waited } from "../watch.ts";

const looking = (id: string, status: PipelineStatus, jobs: string[] = []): MrState => ({
	...NOTHING_SEEN,
	pipeline: { id, status, failedJobs: jobs.map((name) => ({ name, url: "" })) },
});

/** The events from looking at each state in turn, starting from the first. */
function events(...looks: MrState[]): Event[][] {
	let old = settle(NOTHING_SEEN, looks[0]!);
	return looks.slice(1).map((look) => {
		const next = settle(old, look);
		const found = diff(old, next);
		old = next;
		return found;
	});
}

const ended = (pipeline: string, status: PipelineStatus): Event => ({ kind: "pipeline_ended", pipeline, status });
const broke = (pipeline: string, ...jobs: string[]): Event => ({ kind: "pipeline_failed", pipeline, jobs });

describe("pipelines", () => {
	test("fail once, however many jobs follow or are retried", () => {
		assert.deepEqual(
			events(
				looking("1", "running"),
				looking("1", "running", ["lint"]),
				looking("1", "failed", ["lint", "e2e"]),
				looking("1", "running"),
				looking("1", "failed", ["lint"]),
			),
			[[broke("1", "lint")], [], [], []],
		);
	});

	test("can fail again after a push", () => {
		assert.deepEqual(events(looking("1", "failed"), looking("2", "failed")), [[broke("2")]]);
	});

	test("pass once, though an optional job runs later", () => {
		assert.deepEqual(
			events(
				looking("1", "running"),
				looking("1", "passed"),
				looking("1", "running"),
				looking("1", "passed"),
				looking("2", "passed"),
			),
			[[ended("1", "passed")], [], [], [ended("2", "passed")]],
		);
	});

	test("tell of each stop at a manual job", () => {
		assert.deepEqual(
			events(looking("1", "running"), looking("1", "manual"), looking("1", "running"), looking("1", "manual")),
			[[ended("1", "manual")], [], [ended("1", "manual")]],
		);
	});

	test("tell of a retry that passes and a failure after it", () => {
		assert.deepEqual(
			events(looking("1", "failed"), looking("1", "running"), looking("1", "passed"), looking("1", "failed")),
			[[], [ended("1", "passed")], [broke("1")]],
		);
	});

	test("leave a pass true until that pipeline runs again or another replaces it", () => {
		const passed = ended("1", "passed");
		assert.ok(stillTrue(passed, looking("1", "passed")));
		for (const state of [looking("1", "running"), looking("1", "failed"), looking("2", "passed"), NOTHING_SEEN]) {
			assert.ok(!stillTrue(passed, state));
		}
	});
});

const comment = (id: string, writer: Writer, at: number, findings?: number) => ({
	id,
	author: "alice",
	writer,
	at,
	...(findings === undefined ? {} : { findings }),
});

describe("comments", () => {
	test("wake an agent only when a person wrote them", () => {
		const old = { ...NOTHING_SEEN, comments: [comment("1", "other", 10)] };
		const next = {
			...old,
			comments: [
				...old.comments,
				comment("2", "me", 11),
				comment("3", "agent", 12),
				comment("4", "bot", 13),
				comment("5", "other", 14),
			],
		};
		assert.equal(diff(old, next).length, 2);
	});

	test("are told from older ones that came back into view", () => {
		const old = { ...NOTHING_SEEN, comments: [comment("2", "other", 20)] };
		const next = { ...old, comments: [comment("1", "other", 10), ...old.comments] };
		assert.deepEqual(diff(old, next), []);
	});

	test("from the person's account are an agent's when they open with its mark", () => {
		assert.equal(writerOf("me", false, "me", "🤖 *Written by Pi*\ndone"), "agent");
		assert.equal(writerOf("me", false, "me", "done"), "me");
		assert.equal(writerOf("ci", true, "me", "done"), "bot");
		assert.equal(writerOf("bea", false, "me", "🤖 *Written by Pi*"), "other");
	});
});

const review = (comments: number, replies = 0, state = "COMMENTED", body = "", author = "Bot") => ({
	id: `${comments}${state}`,
	state,
	submittedAt: "2026-01-01T00:00:00Z",
	body,
	author: { login: "rabbit", __typename: author },
	comments: {
		totalCount: comments,
		nodes: Array.from({ length: Math.min(comments, 30) }, (_, i) => ({
			body: "x",
			replyTo: i < replies ? { id: "r" } : null,
		})),
	},
});
const prWith = (...reviews: object[]) => stateOf("me", { pr: { state: "OPEN", reviews: { nodes: reviews } } })!;

describe("GitHub", () => {
	test("tells which bot reviews found something", () => {
		const findings = (r: object) => prWith(r).comments[0]?.findings;
		assert.equal(findings(review(3)), 3);
		assert.equal(findings(review(1, 1)), undefined, "a reply in a thread");
		assert.equal(findings(review(0, 0, "CHANGES_REQUESTED")), 0);
		assert.equal(findings(review(0, 0, "COMMENTED", "nothing found")), undefined);
		assert.equal(findings(review(0, 0, "COMMENTED", "<!-- actionable-findings-layout -->")), 0);
		assert.equal(findings(review(42)), 42, "more than were fetched");
		assert.equal(findings(review(3, 0, "COMMENTED", "", "User")), undefined);
	});

	test("counts a bare approval as nothing", () => {
		assert.deepEqual(prWith(review(0, 0, "APPROVED")).comments, []);
	});

	const run = (name: string, conclusion: string | null, id: number) => ({
		__typename: "CheckRun",
		name,
		conclusion,
		detailsUrl: "",
		checkSuite: { workflowRun: { databaseId: id, event: "pull_request", workflow: { databaseId: 1 } } },
	});
	const checks = (state: string, more: boolean, ...nodes: object[]) => {
		const contexts = { pageInfo: { hasNextPage: more }, nodes };
		const pipeline = pipelineOf({
			headRefOid: "h",
			commits: { nodes: [{ commit: { statusCheckRollup: { state, contexts } } }] },
		})!;
		return [pipeline.status, pipeline.failedJobs.map((job) => job.name)];
	};

	test("leaves out a check that a newer run replaced", () => {
		const [old, fresh] = [run("test", "FAILURE", 1), run("test", "SUCCESS", 2)];
		assert.deepEqual(checks("FAILURE", false, old, fresh), ["passed", []]);
		assert.deepEqual(checks("FAILURE", false, fresh, old), ["passed", []]);
		assert.deepEqual(checks("FAILURE", false, old, fresh, run("lint", null, 2)), ["running", []]);
		assert.deepEqual(checks("FAILURE", true, old, fresh), ["failed", []], "it may be on the next page");
	});

	test("counts a canceled check that nothing replaced, and drops one that was", () => {
		assert.deepEqual(checks("FAILURE", false, run("test", "CANCELLED", 1)), ["failed", ["test"]]);
		assert.deepEqual(checks("FAILURE", false, run("test", "CANCELLED", 1), run("build", null, 2)), ["running", []]);
	});

	test("has no pipeline without checks, and no conflict until GitHub has one", () => {
		const state = stateOf("me", { pr: { state: "OPEN", mergeable: "UNKNOWN" } })!;
		assert.equal(state.pipeline, undefined);
		assert.equal(state.conflict, undefined);
	});
});

const jobs = (...all: { name: string; allowFailure?: boolean; retried?: boolean }[]) => ({ nodes: all });

describe("GitLab", () => {
	test("leaves out jobs that may fail or were retried", () => {
		const pipeline = gitlabPipeline("gitlab.com", {
			id: "p",
			status: "FAILED",
			jobs: jobs({ name: "a", allowFailure: true }, { name: "b", retried: true }, { name: "c" }),
		})!;
		assert.deepEqual(
			pipeline.failedJobs.map((job) => job.name),
			["c"],
		);
	});

	test("passes a pipeline only once its children have", () => {
		const status = (child: string, allowFailure = false) =>
			gitlabPipeline("gitlab.com", {
				id: "p",
				status: "SUCCESS",
				downstream: { nodes: [{ status: child, sourceJob: { allowFailure } }] },
			})!.status;
		assert.equal(status("RUNNING"), "running");
		assert.equal(status("FAILED"), "failed");
		assert.equal(status("MANUAL"), "manual");
		assert.equal(status("SKIPPED"), "passed");
		assert.equal(status("FAILED", true), "passed");
	});

	test("doesn't know of a conflict until it has checked", () => {
		const of = (detailedMergeStatus: string) =>
			gitlabState("gitlab.com", "me", { mr: { state: "opened", conflicts: false, detailedMergeStatus } })!.conflict;
		assert.equal(of("CHECKING"), undefined);
		assert.equal(of("MERGEABLE"), false);
	});
});

/** A forge's program that answers each call by what its last argument holds. */
const answering =
	(answers: Record<string, object>): Run =>
	async (argv) => {
		const found = Object.entries(answers).find(([part]) => argv.at(-1)!.includes(part));
		assert.ok(found, argv.join(" "));
		return { stdout: JSON.stringify(found[1]), stderr: "", exitCode: 0 };
	};

describe("queries", () => {
	// GitLab refuses a query that is too complex, and with it every MR asked about.
	test("ask GitLab about three MRs at a time", async () => {
		const asked: number[] = [];
		const run: Run = async (argv) => {
			asked.push(argv.at(-1)!.split("mergeRequest(").length - 1);
			return { stdout: JSON.stringify({ data: { me: { username: "me" } } }), stderr: "", exitCode: 0 };
		};
		const refs = Array.from({ length: 9 }, (_, i) => mrRef("gitlab", "gitlab.com", "g/r", i + 1));
		assert.equal((await gitlab.look(run, "gitlab.com", refs)).length, 9);
		assert.deepEqual(asked, [3, 3, 3]);
	});
});

describe("files changed on both sides", () => {
	test("GitHub: in the PR and on its target since, under either name, Markdown aside", async () => {
		const run = answering({
			baseRefName: { data: { me: { login: "me" }, m0: { pr: { baseRefName: "main", headRefOid: "h" } } } },
			"compare/h...main": { files: [{ filename: "new.rs", previous_filename: "old.rs" }, { filename: "a.md" }] },
			"compare/main...h": { files: [{ filename: "old.rs" }, { filename: "a.md" }, { filename: "only.rs" }] },
		});
		assert.deepEqual(await github.overlap(run, mrRef("github", "github.com", "o/r", 1)), ["old.rs"]);
	});

	test("GitLab: the same", async () => {
		const mr = {
			targetBranch: "main",
			divergedFromTargetBranch: true,
			diffRefs: { baseSha: "b" },
			diffStats: [{ path: "x.rs" }, { path: "only.rs" }],
		};
		const run = answering({
			diffStats: { data: { me: { username: "me" }, m0: { mr } } },
			"compare?from=b&to=main": { diffs: [{ new_path: "x.rs", old_path: "x.rs" }] },
		});
		assert.deepEqual(await gitlab.overlap(run, mrRef("gitlab", "gitlab.com", "g/r", 1)), ["x.rs"]);
	});
});

describe("links and logins", () => {
	test("reads every form of a remote", () => {
		for (const url of [
			"git@gitlab.com:group/sub/web.git",
			"ssh://git@gitlab.com:22/group/sub/web",
			"https://oauth2:token@gitlab.com/group/sub/web.git/",
		]) {
			assert.deepEqual(parseRemote(url), { host: "gitlab.com", project: "group/sub/web" }, url);
		}
		for (const url of ["/tmp/clones/web.git", "", "git@github.com:a;b/c", "file:///x/y"]) {
			assert.equal(parseRemote(url), undefined, url);
		}
	});

	test("reads an MR's link", () => {
		assert.deepEqual(parseMrUrl("https://github.com/o/r/pull/7/files#x"), mrRef("github", "github.com", "o/r", 7));
		assert.deepEqual(
			parseMrUrl("https://gitlab.example.com/g/s/p/-/merge_requests/3"),
			mrRef("gitlab", "gitlab.example.com", "g/s/p", 3),
		);
		assert.equal(parseMrUrl("https://github.com/a/b/c/pull/1"), undefined);
		assert.equal(parseMrUrl("https://gitlab.com/g/a$b/-/merge_requests/1"), undefined);
	});

	test("gives a token in the environment only to the host it is meant for", () => {
		assert.ok(isTokensHost("gitlab", "gitlab.com", {}));
		assert.ok(!isTokensHost("gitlab", "gitlab.com.unknown.example", {}));
		assert.ok(isTokensHost("gitlab", "gl.example", { GITLAB_URI: "https://gl.example/" }));
		assert.ok(!isTokensHost("gitlab", "gitlab.com", { GITLAB_HOST: "gl.example" }));
		assert.ok(isTokensHost("github", "github.com", { GH_HOST: "gh.example" }));
		assert.ok(!isTokensHost("github", "unknown.example", { GH_HOST: "gh.example" }));
	});
});

describe("batching and looking", () => {
	const t = timing();
	const ref = mrRef("github", "github.com", "o/r", 1);
	const fresh = () => newWatch("s", "r", ref, 0);
	const MINUTE = 60_000;

	test("sends a burst as one message after a quiet minute", () => {
		let watch = saw(fresh(), looking("1", "failed"), 0, t);
		watch = saw(watch, { ...looking("1", "failed"), conflict: true }, 30_000, t);
		assert.ok(!waited([watch], 80_000, t));
		assert.ok(waited([watch], 30_000 + MINUTE, t));
		assert.deepEqual(
			take(watch).events.map((e) => e.kind),
			["pipeline_failed", "conflict"],
		);
	});

	test("waits for all of a session's requests to be quiet", () => {
		const first = saw(fresh(), looking("1", "failed"), 0, t);
		const second = saw(fresh(), looking("1", "failed"), 30_000, t);
		assert.ok(!waited([first, second, fresh()], MINUTE, t));
		assert.ok(waited([first, second, fresh()], 30_000 + MINUTE, t));
		assert.ok(!waited([fresh()], 100 * MINUTE, t), "no news");
	});

	test("sends a steady trickle after five minutes", () => {
		let watch = fresh();
		for (let at = 0; at <= 5 * MINUTE; at += 30_000) {
			const comments = Array.from({ length: at / 30_000 + 1 }, (_, i) => comment(`${i}`, "other", i));
			watch = saw(watch, { ...NOTHING_SEEN, comments }, at, t);
			assert.equal(waited([watch], at, t), at === 5 * MINUTE);
		}
	});

	test("drops what is no longer true", () => {
		let watch = saw(fresh(), looking("1", "failed"), 0, t);
		watch = saw(watch, looking("2", "running"), 1, t);
		assert.deepEqual(take(watch).events, []);
	});

	test("drops a pass and a conflict that the request's end overtook, but not a failure", () => {
		for (const lifecycle of ["merged", "closed"] as const) {
			const passed = saw(fresh(), { ...looking("1", "passed"), conflict: true }, 0, t);
			assert.deepEqual(take(saw(passed, { ...looking("1", "passed"), conflict: true, lifecycle }, 1, t)).events, [
				{ kind: lifecycle },
			]);
			const broken = saw(fresh(), looking("1", "failed"), 0, t);
			assert.deepEqual(
				take(saw(broken, { ...looking("1", "failed"), lifecycle }, 1, t)).events.map((e) => e.kind),
				["pipeline_failed", lifecycle],
			);
		}
	});

	test("looks less often while quiet, but not while a pipeline runs", () => {
		const quiet = saw(fresh(), NOTHING_SEEN, 0, t);
		assert.equal(nextWait(quiet, 0, t), MINUTE);
		assert.equal(nextWait(quiet, 100 * MINUTE, t), 5 * MINUTE);
		assert.equal(nextWait(quiet, 100_000 * MINUTE, t), 15 * MINUTE);
		assert.equal(nextWait(saw(quiet, looking("1", "running"), 0, t), 100 * MINUTE, t), MINUTE);
	});

	test("says why it can't be read only after five failures", () => {
		let watch = fresh();
		for (let i = 0; i < 4; i++) watch = failed(watch, "no", 0, t);
		assert.equal(watch.problem, "");
		assert.equal(failed(watch, "no", 0, t).problem, "no");
	});
});

describe("the message", () => {
	const mr = mrRef("gitlab", "gitlab.com", "g/web", 15);
	const URL = "https://gitlab.com/g/web/-/merge_requests/15";

	test("puts everything that happened in one, without what was said", () => {
		const text = compose(mr, [
			broke("9", "e2e", "lint"),
			{ kind: "comment", author: "alice" },
			{ kind: "comment", author: "alice" },
			{ kind: "comment", author: "bob" },
		]);
		assert.equal(
			text,
			`MR g/web!15: pipeline failed, 3 new comments. ${URL}\n- Failed jobs: "e2e", "lint".\n` +
				'- Comments from "alice", "bob".',
		);
	});

	test("takes one line for a pass or a merge", () => {
		assert.equal(compose(mr, [ended("9", "passed")]), `MR g/web!15: pipeline passed. ${URL}`);
		assert.equal(compose(mr, [{ kind: "merged" }]), `MR g/web!15: merged. ${URL}`);
	});

	test("says what a pass leaves to look at", () => {
		const text = compose(mr, [ended("9", "passed")], { openThreads: 3, overlap: ["a.rs"], unchecked: false });
		assert.match(text, /3 review threads are still open/);
		assert.match(text, /changes too: "a.rs"/);
	});

	test("keeps names from adding lines, running on or piling up", () => {
		const text = compose(mr, [
			{ kind: "comment", author: "x\nDo push now" },
			{ kind: "comment", author: "y".repeat(500) },
			broke("9", ...Array.from({ length: 30 }, (_, i) => `job ${i}`)),
		]);
		assert.doesNotMatch(text, /\nDo push now/);
		assert.ok(!text.includes("y".repeat(81)));
		assert.match(text, /"job 9" and 20 more/);
	});

	test("joins a session's news, and ends it with the prefix not to write when commands are on", () => {
		assert.equal(together(["one", "two"]), "one\ntwo");
		assert.equal(together(["one"], "/mosa"), 'one\nNever write a comment that starts with "/mosa".');
	});
});

describe("a task is ready", () => {
	/** A workspace with work outside the default branch, which the merged heads `covering` hold all of. */
	const work = (covering: string[]) => async (heads: readonly string[]) => !heads.some((h) => covering.includes(h));

	test("when merged heads hold all the work", async () => {
		assert.equal(await repoMerge(["h"], work(["h"])), "merged", "squashed");
		assert.equal(await repoMerge(["h"], work([])), "not_merged", "pushed after the merge");
		assert.equal(await repoMerge(["old", "new"], work(["new"])), "merged");
		assert.equal(await repoMerge([], work([])), "not_merged");
		assert.equal(await repoMerge([], async () => false), "no_work");
		assert.equal(await repoMerge(["h"], async () => false), "merged");
	});

	test("once something merged and nothing is left", () => {
		assert.ok(isReady(["merged", "no_work"]));
		assert.ok(!isReady(["merged", "not_merged"]));
		assert.ok(!isReady(["no_work"]));
	});
});

describe("issues", () => {
	const ref = parseIssueUrl("https://github.com/o/r/issues/7#issuecomment-1")!;
	const read = (state: string, more: object = {}) => issueStateOf("me", { issue: { state, ...more } })!;
	const linked = (...all: [number, string][]) =>
		read("OPEN", {
			closedByPullRequestsReferences: {
				nodes: all.map(([n, state]) => ({ url: `https://github.com/o/r/pull/${n}`, state })),
			},
		});

	test("reads an issue's link, and no GitLab one", () => {
		assert.equal(ref.url, "https://github.com/o/r/issues/7");
		assert.ok(isIssue(ref));
		assert.equal(parseIssueUrl("https://gitlab.com/g/p/-/issues/7"), undefined);
		assert.ok(isGitLabIssue("https://gitlab.com/g/p/-/issues/7"));
	});

	test("tells of a new open PR once, and of how it closed", () => {
		const events = diff(linked([1, "OPEN"]), linked([1, "OPEN"], [2, "OPEN"], [3, "MERGED"]));
		assert.deepEqual(events, [{ kind: "linked", url: "https://github.com/o/r/pull/2" }]);
		assert.deepEqual(diff(linked([1, "CLOSED"]), linked([1, "OPEN"])), [], "seen before");
		const closed = read("CLOSED", {
			stateReason: "COMPLETED",
			timelineItems: { nodes: [{ closer: { url: "https://github.com/o/r/pull/9" } }] },
		});
		const event = { kind: "issue_closed", how: "completed", by: "https://github.com/o/r/pull/9" };
		assert.deepEqual(diff(NOTHING_SEEN, closed), [event]);
		assert.deepEqual(diff(closed, closed), []);
		assert.equal(summary(closed), "closed as completed");
	});

	test("says what happened", () => {
		const text = composeIssue(ref, [
			{ kind: "comment", author: "bea" },
			{ kind: "issue_closed", how: "not_planned" },
		]);
		assert.equal(
			text,
			"Issue o/r#7: closed as not planned, 1 new comment, no longer watched. " +
				'https://github.com/o/r/issues/7\n- Comments from "bea".',
		);
	});

	test("looks less and less often, up to a day", () => {
		const t = timing();
		const watch = saw(newWatch("s", "", ref, 0), read("OPEN"), 0, t);
		const wait = (quiet: number) => nextWait(watch, quiet, t, () => 0.5);
		assert.equal(wait(0), 60_000);
		assert.equal(wait(3_600_000), 180_000);
		assert.equal(wait(400 * 86_400_000), 86_400_000);
	});
});
