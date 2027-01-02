// GitHub's answers as the pane shows them.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mrRef, parseIssueUrl } from "../../shared/forge/refs.ts";
import { filesOf, itemOf } from "../github.ts";
import { recorded } from "./recorded.ts";

const PULL = mrRef("github", "github.com", "jj-vcs/jj", 10982);

test("a pull request: what it is, and where it stands", () => {
	const item = itemOf(PULL, recorded.githubPull().data.m0, "me")!;
	assert.deepEqual(
		[item.kind, item.label, item.title, item.state, item.url, item.home],
		[
			"pull",
			"jj-vcs/jj#10982",
			"Allow custom prompt tools",
			"open",
			"https://github.com/jj-vcs/jj/pull/10982",
			"https://github.com/jj-vcs/jj",
		],
	);
	assert.ok(item.at > Date.parse("2026-01-01"));
	assert.ok(item.body.length > 0);
	const { added, files, conflict, review, into } = item.pull!;
	assert.deepEqual(
		{ added, files, conflict, review, into },
		{
			added: recorded.githubPull().data.m0.item.additions,
			files: 11,
			conflict: true,
			review: "required",
			into: "main",
		},
	);
});

test("its threads say where they are; a review that says nothing is left out", () => {
	const item = itemOf(PULL, recorded.githubPull().data.m0, "me")!;
	const threads = item.entries.filter((entry) => entry.kind === "thread");
	assert.equal(threads.length, 9);
	assert.deepEqual(threads.map(({ path, line, resolved }) => [path, line, resolved]).slice(0, 2), [
		["cli/src/commands/converge.rs", 1, false],
		["changelog/feature/prompt-tool.md", 2, false],
	]);
	assert.ok(item.entries.every((entry) => entry.body !== ""));
	const times = item.entries.map((entry) => entry.at);
	assert.deepEqual(
		times,
		times.toSorted((a, b) => a - b),
	);
});

test("its checks: failed ones first, each with its workflow, and a log for a job", () => {
	const { checks } = itemOf(PULL, recorded.githubPull().data.m0, "me")!.pull!;
	assert.deepEqual(
		checks.slice(0, 3).map(({ name, state, log }) => [name, state, log]),
		[
			["check (changelog notes)", "failed", true],
			["check (rumdl)", "failed", true],
			checks.slice(2, 3).map(({ name, state, log }) => [name, state, log])[0],
		],
	);
	assert.notEqual(checks[2]!.state, "failed");
	assert.match(checks[0]!.url, /\/actions\/runs\/\d+\/job\/\d+$/);
	const skipped = checks.filter((check) => check.state === "skipped");
	assert.ok(skipped.length > 0 && skipped.every((check) => !check.log));
});

test("reviews with a verdict are told apart, and a draft from an open one", () => {
	const answer = recorded.githubPull().data.m0;
	const review = { ...answer.item.reviews.nodes[0], submittedAt: "2027-01-01T00:00:00Z" };
	answer.item.isDraft = true;
	answer.item.reviews.nodes = [
		{ ...review, id: "1", state: "APPROVED", body: "" },
		{ ...review, id: "2", state: "CHANGES_REQUESTED", body: "No." },
		{ ...review, id: "3", state: "PENDING", body: "Not sent yet" },
	];
	const item = itemOf(PULL, answer, "me")!;
	assert.equal(item.state, "draft");
	assert.deepEqual(
		item.entries
			.filter((entry) => entry.kind !== "thread" && entry.kind !== "comment")
			.map(({ kind, body }) => [kind, body]),
		[
			["approved", ""],
			["changes", "No."],
		],
	);
});

test("an issue, also behind a pull request's link", () => {
	const ref = parseIssueUrl("https://github.com/jj-vcs/jj/issues/11052")!;
	for (const asked of [ref, { ...PULL, number: 11052 }]) {
		const item = itemOf(asked, recorded.githubIssue().data.m0, "me")!;
		assert.deepEqual([item.kind, item.state, item.entries.length, item.pull], ["issue", "open", 4, undefined]);
		assert.equal(item.url, "https://github.com/jj-vcs/jj/issues/11052");
	}
});

test("a number that is nothing", () => assert.equal(itemOf(PULL, { url: "x", item: null }, "me"), undefined));

test("changed files, with their hunks", () => {
	const files = filesOf(recorded.githubPullFiles());
	assert.equal(files.length, 11);
	assert.deepEqual([files[0]!.path, files[0]!.status], ["changelog/feature/prompt-tool.md", "added"]);
	assert.ok(files.every((file) => file.patch?.startsWith("@@ ")));
	const [binary] = filesOf([
		{ filename: "a.png", status: "renamed", previous_filename: "b.png", additions: 0, deletions: 0 },
	]);
	assert.deepEqual(binary, { path: "a.png", from: "b.png", status: "renamed", added: 0, removed: 0 });
});

test("what the person may do: theirs by the repository's rules, and nothing once it is merged", () => {
	const answer = recorded.githubPull().data.m0;
	const may = () => {
		const { mayComment, pull } = itemOf(PULL, answer, "me")!;
		const { mayApprove, ways, merging, deletes } = pull!;
		return { mayComment, mayApprove, ways, merging, deletes };
	};
	// As recorded: anyone may comment and approve, and only those who can push may merge.
	assert.deepEqual(may(), { mayComment: true, mayApprove: true, ways: [], merging: "blocked", deletes: true });
	assert.equal(itemOf(PULL, answer, "me")!.pull!.head, answer.item.headRefOid);

	Object.assign(answer, { viewerPermission: "WRITE", viewerDefaultMergeMethod: "REBASE" });
	Object.assign(answer.item, { mergeStateStatus: "UNSTABLE", isCrossRepository: true });
	assert.deepEqual(may(), {
		mayComment: true,
		mayApprove: true,
		ways: ["rebase", "merge"],
		merging: "ready",
		deletes: false,
	});
	for (const [status, merging] of [
		["CLEAN", "ready"],
		["UNKNOWN", "unknown"],
		["BLOCKED", "blocked"],
		["BEHIND", "blocked"],
	]) {
		answer.item.mergeStateStatus = status;
		assert.equal(may().merging, merging, status);
	}

	// An approval counts for the commit it was given to.
	answer.item.viewerLatestReview = { state: "APPROVED", commit: { oid: "an older one" } };
	assert.equal(may().mayApprove, true);
	answer.item.viewerLatestReview.commit.oid = answer.item.headRefOid;
	assert.equal(may().mayApprove, false);
	Object.assign(answer.item, { viewerLatestReview: null, viewerDidAuthor: true });
	assert.equal(may().mayApprove, false);

	Object.assign(answer.item, { viewerDidAuthor: false, mergeStateStatus: "UNKNOWN", pullState: "MERGED" });
	const { mayApprove, ways, merging } = may();
	assert.deepEqual([mayApprove, ways, merging], [false, [], "blocked"]);
});

test("a locked conversation takes comments from those who can push, and an archived repository none", () => {
	const answer = recorded.githubIssue().data.m0;
	const ref = parseIssueUrl("https://github.com/jj-vcs/jj/issues/11052")!;
	const mayComment = () => itemOf(ref, answer, "me")!.mayComment;
	answer.item.locked = true;
	assert.equal(mayComment(), false);
	answer.viewerPermission = "WRITE";
	assert.equal(mayComment(), true);
	answer.isArchived = true;
	assert.equal(mayComment(), false);
});
