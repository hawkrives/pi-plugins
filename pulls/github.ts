// GitHub's answers about a pull request or an issue, as the pane shows them.

import { checkFailed, checkOutcome, replaced } from "../shared/forge/checks.ts";
import { type Json, list, textOf, timeOf } from "../shared/forge/forge.ts";
import type { MrRef } from "../shared/forge/refs.ts";
import { hasRun, inOrder } from "./checks.ts";
import type { ChangedFile, Check, CheckState, Entry, Item, MergeWay, Note } from "./contract.ts";
import { jobOf } from "./log.ts";

const count = (value: Json): number => (typeof value === "number" ? value : 0);

const noteOf = (value: Json): Note => ({
	// GitHub gives no author once the account is deleted.
	author: textOf(value.author?.login) || "ghost",
	at: timeOf(value.submittedAt ?? value.createdAt),
	body: textOf(value.body),
	url: textOf(value.url),
});

const VERDICTS: Record<string, Entry["kind"]> = { APPROVED: "approved", CHANGES_REQUESTED: "changes" };

function reviewOf(review: Json): Entry[] {
	const kind = VERDICTS[textOf(review.state)] ?? "review";
	// One that only holds comments on lines says nothing itself: those are threads.
	if (review.state === "PENDING" || (kind === "review" && textOf(review.body) === "")) return [];
	return [{ id: textOf(review.id), kind, ...noteOf(review), replies: [] }];
}

function threadOf(thread: Json): Entry[] {
	const [first, ...replies] = list(thread.comments).map(noteOf);
	if (first === undefined) return [];
	return [
		{
			id: textOf(thread.id),
			kind: "thread",
			...first,
			replies,
			path: textOf(thread.path),
			line: count(thread.line),
			resolved: thread.isResolved === true,
			outdated: thread.isOutdated === true,
		},
	];
}

const CHECKS: Record<string, CheckState> = {
	SUCCESS: "passed",
	NEUTRAL: "skipped",
	SKIPPED: "skipped",
	CANCELLED: "canceled",
	STALE: "canceled",
	IN_PROGRESS: "running",
	PENDING: "running",
	EXPECTED: "waiting",
};

function checkOf(check: Json): Check {
	const run = check.__typename === "CheckRun";
	const outcome = checkOutcome(check);
	const url = textOf(run ? check.detailsUrl : check.targetUrl);
	const state = CHECKS[outcome] ?? (checkFailed(check) ? "failed" : (CHECKS[textOf(check.status)] ?? "waiting"));
	return {
		name: textOf(run ? check.name : check.context),
		group: textOf(check.checkSuite?.workflowRun?.workflow?.name),
		state,
		url,
		log: hasRun(state) && jobOf(url) !== undefined,
	};
}

/** Whether the person can push to `repo`, and so merge there. */
const mayPush = (repo: Json) =>
	repo.isArchived !== true && ["ADMIN", "MAINTAIN", "WRITE"].includes(textOf(repo.viewerPermission));

function waysOf(repo: Json): MergeWay[] {
	if (!mayPush(repo)) return [];
	const own = textOf(repo.viewerDefaultMergeMethod).toLowerCase();
	const allowed: Record<MergeWay, Json> = {
		merge: repo.mergeCommitAllowed,
		squash: repo.squashMergeAllowed,
		rebase: repo.rebaseMergeAllowed,
	};
	return (["merge", "squash", "rebase"] as const)
		.filter((way) => allowed[way] === true)
		.sort((a, b) => Number(b === own) - Number(a === own));
}

/** `UNSTABLE`: a check failed that isn't required. */
const MERGING: Record<string, NonNullable<Item["pull"]>["merging"]> = {
	CLEAN: "ready",
	HAS_HOOKS: "ready",
	UNSTABLE: "ready",
	UNKNOWN: "unknown",
};

/** `open`: neither merged nor closed. */
function pullOf(pull: Json, repo: Json, open: boolean): NonNullable<Item["pull"]> {
	const contexts = pull.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts;
	const all = list(contexts);
	const fork = pull.isCrossRepository === true ? `${textOf(pull.headRepositoryOwner?.login) || "ghost"}:` : "";
	const head = textOf(pull.headRefOid);
	const last = pull.viewerLatestReview;
	const approved = last?.state === "APPROVED" && last.commit?.oid === head;
	const reviews = { APPROVED: "approved", CHANGES_REQUESTED: "changes", REVIEW_REQUIRED: "required" } as const;
	return {
		from: `${fork}${textOf(pull.headRefName)}`,
		into: textOf(pull.baseRefName),
		added: count(pull.additions),
		removed: count(pull.deletions),
		files: count(pull.changedFiles),
		conflict: pull.mergeable === "CONFLICTING",
		review: reviews[textOf(pull.reviewDecision) as keyof typeof reviews] ?? "",
		checks: inOrder(all.filter((check) => !replaced(check, all)).map(checkOf)),
		moreChecks: contexts?.pageInfo?.hasNextPage === true,
		head,
		mayApprove: open && repo.isArchived !== true && pull.viewerDidAuthor !== true && !approved,
		ways: open ? waysOf(repo) : [],
		merging: !open || pull.isDraft === true ? "blocked" : (MERGING[textOf(pull.mergeStateStatus)] ?? "blocked"),
		// A fork's branch is the fork's.
		deletes: repo.deleteBranchOnMerge === true && pull.isCrossRepository !== true,
	};
}

/** `repo` as `itemQuery` asks for it for `me`; `undefined` when it has no such number. */
export function itemOf(ref: MrRef, repo: Json, me: string): Item | undefined {
	const value = repo?.item;
	if (typeof value?.title !== "string") return undefined;
	const issue = value.__typename === "Issue";
	const state = textOf(issue ? value.issueState : value.pullState);
	const open = value.isDraft === true ? "draft" : "open";
	const entries: Entry[] = [
		...list(value.comments).map(
			(each): Entry => ({ id: textOf(each.id), kind: "comment", ...noteOf(each), replies: [] }),
		),
		...list(value.reviews).flatMap(reviewOf),
		...list(value.reviewThreads).flatMap(threadOf),
	];
	return {
		kind: issue ? "issue" : "pull",
		forge: "github",
		label: `${ref.project}#${ref.number}`,
		home: textOf(repo.url),
		title: value.title,
		state: state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : open,
		...noteOf(value),
		labels: list(value.labels).map((label) => textOf(label.name)),
		entries: entries.sort((a, b) => a.at - b.at),
		older: [value.comments, value.reviews, value.reviewThreads].some(
			(all) => all?.pageInfo?.hasPreviousPage === true,
		),
		me,
		mayComment: repo.isArchived !== true && (value.locked !== true || mayPush(repo)),
		...(issue ? {} : { pull: pullOf(value, repo, state === "OPEN") }),
	};
}

const STATUS: Record<string, ChangedFile["status"]> = { added: "added", removed: "removed", renamed: "renamed" };

/** One page of a pull request's files. */
export const filesOf = (files: Json): ChangedFile[] =>
	(Array.isArray(files) ? files : []).map((file: Json) => ({
		path: textOf(file.filename),
		from: textOf(file.previous_filename) || textOf(file.filename),
		status: STATUS[textOf(file.status)] ?? "changed",
		added: count(file.additions),
		removed: count(file.deletions),
		...(textOf(file.patch) === "" ? {} : { patch: textOf(file.patch) }),
	}));
