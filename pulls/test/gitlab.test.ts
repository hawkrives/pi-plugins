// GitLab's answers as the pane shows them.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mrRef } from "../../shared/forge/refs.ts";
import { checksOf, filesOf, itemOf } from "../gitlab.ts";
import { parseLink } from "../target.ts";
import { recorded } from "./recorded.ts";

const MERGE = mrRef("gitlab", "gitlab.com", "gitlab-org/cli", 4898);

test("a merge request: what it is, and where it stands", () => {
	const item = itemOf(MERGE, recorded.gitlabMerge().data.m0, "me")!;
	assert.deepEqual(
		[item.kind, item.label, item.state, item.home, item.pull!.files, item.pull!.into, item.pull!.conflict],
		["pull", "gitlab-org/cli!4898", "open", "https://gitlab.com/gitlab-org/cli", 6, "main", false],
	);
	assert.ok(item.labels.length > 0);
});

test("what people said is kept, GitLab's own notes are not, but for a verdict", () => {
	const { entries } = itemOf(MERGE, recorded.gitlabMerge().data.m0, "me")!;
	assert.ok(!entries.some((entry) => /^(assigned to|requested review|added 1 commit)/.test(entry.body)));
	assert.deepEqual(
		entries.filter((entry) => entry.kind === "changes").map(({ author, body }) => [author, body]),
		[["GitLabDuo", ""]],
	);
	const threads = entries.filter((entry) => entry.kind === "thread");
	assert.deepEqual(
		threads.map(({ path, line, resolved, replies }) => [path, line, resolved, replies.length]),
		[165, 59, 140].map((line) => ["internal/commands/mr/mrutils/position.go", line, true, 1]),
	);
});

test("jobs: the failed one first, from the fork whose pipeline it is", () => {
	const { checks, moreChecks } = checksOf("gitlab.com", recorded.gitlabMergeJobs().data.m0);
	assert.equal(checks.length, 13);
	assert.deepEqual([checks[0]!.name, checks[0]!.state, checks[0]!.log], ["lint", "failed", true]);
	assert.match(checks[0]!.url, /^https:\/\/gitlab\.com\/[\w-]+\/cli\/-\/jobs\/\d+$/);
	// Nobody has started it, so it has no log.
	const waiting = checks.find((check) => check.name === "govulncheck")!;
	assert.deepEqual([waiting.state, waiting.log], ["manual", false]);
	assert.equal(moreChecks, false);
});

test("a failure that is allowed is a warning, a retried job is left out, and a child pipeline's jobs count", () => {
	const answer = recorded.gitlabMergeJobs().data.m0;
	const pipeline = answer.item.headPipeline;
	const [job] = pipeline.jobs.nodes;
	const jobs = (...nodes: unknown[]) => ({ pageInfo: { hasNextPage: false }, nodes });
	pipeline.jobs = jobs(
		{ ...job, name: "a", status: "FAILED", allowFailure: true },
		{ ...job, name: "b", status: "FAILED", retried: true },
	);
	const child = { project: { fullPath: "g/p" }, path: "/g/p/-/pipelines/1", status: "FAILED" };
	pipeline.downstream.nodes = [
		{ ...child, sourceJob: { name: "child" }, jobs: jobs({ ...job, name: "c", status: "FAILED" }) },
		{ ...child, sourceJob: { name: "other" }, jobs: jobs() },
		{ ...child, sourceJob: { name: "again", retried: true }, jobs: jobs({ ...job, name: "d" }) },
	];
	assert.deepEqual(
		checksOf("gitlab.com", answer).checks.map(({ name, state, group, log }) => [name, state, group, log]),
		[
			["c", "failed", "child", true],
			["other", "failed", "", false],
			["a", "warned", job.stage.name, true],
		],
	);
});

test("a pipeline whose jobs can't be seen still shows how it ended", () => {
	const answer = recorded.gitlabMergeJobs().data.m0;
	answer.item.headPipeline.jobs.nodes = [];
	assert.deepEqual(
		checksOf("gitlab.com", answer).checks.map(({ name, state, log }) => [name, state, log]),
		[["", "failed", false]],
	);
	answer.item.headPipeline = null;
	assert.deepEqual(checksOf("gitlab.com", answer).checks, []);
});

test("an issue", () => {
	const ref = parseLink("https://gitlab.com/gitlab-org/cli/-/issues/8792")!;
	const item = itemOf(ref, recorded.gitlabIssue().data.m0, "me")!;
	assert.deepEqual(
		[item.kind, item.label, item.state, item.entries.length, item.url],
		["issue", "gitlab-org/cli#8792", "open", 3, "https://gitlab.com/gitlab-org/cli/-/issues/8792"],
	);
});

test("changed files: lines are counted, and one too large has no hunks", () => {
	const files = filesOf(recorded.gitlabMergeFiles());
	const sum = recorded.gitlabMerge().data.m0.item.diffStatsSummary;
	assert.equal(
		files.reduce((all, file) => all + file.added, 0),
		sum.additions,
	);
	assert.equal(
		files.reduce((all, file) => all + file.removed, 0),
		sum.deletions,
	);
	const [large] = filesOf([{ new_path: "a", old_path: "a", new_file: true, diff: "", too_large: true }]);
	assert.deepEqual(large, { path: "a", from: "a", status: "added", added: 0, removed: 0 });
});

test("what the person may do, as GitLab says it", () => {
	const answer = recorded.gitlabMerge().data.m0;
	const may = () => {
		const { mayComment, pull } = itemOf(MERGE, answer, "me")!;
		const { mayApprove, ways, merging, deletes } = pull!;
		return { mayComment, mayApprove, ways, merging, deletes };
	};
	assert.deepEqual(may(), { mayComment: true, mayApprove: false, ways: [], merging: "blocked", deletes: true });
	assert.equal(itemOf(MERGE, answer, "me")!.pull!.head, answer.item.diffHeadSha);

	answer.item.may = { canApprove: true, canMerge: true };
	answer.item.detailedMergeStatus = "MERGEABLE";
	answer.item.shouldRemoveSourceBranch = false;
	assert.deepEqual(may(), {
		mayComment: true,
		mayApprove: true,
		ways: ["squash", "merge"],
		merging: "ready",
		deletes: false,
	});
	answer.item.squashOnMerge = false;
	assert.deepEqual(may().ways, ["merge", "squash"]);
	answer.item.squashReadOnly = true;
	assert.deepEqual(may().ways, ["merge"]);
	answer.item.detailedMergeStatus = "CHECKING";
	assert.equal(may().merging, "unknown");

	answer.item.approvedBy.nodes = [{ username: "me" }];
	assert.equal(may().mayApprove, false);
	Object.assign(answer.item, { state: "merged", approvedBy: { nodes: [] } });
	const { mayApprove, ways, merging } = may();
	assert.deepEqual([mayApprove, ways, merging], [false, [], "blocked"]);
});
