// GitLab's answers about a merge request or an issue, as the pane shows them.

import { type Json, list, textOf, timeOf } from "../shared/forge/forge.ts";
import { isIssue, type MrRef } from "../shared/forge/refs.ts";
import { hasRun, inOrder } from "./checks.ts";
import type { ChangedFile, Check, CheckState, Entry, Item, MergeWay, Note } from "./contract.ts";
import { parseHunks } from "./diff.ts";
import { labelOf } from "./target.ts";

const count = (value: Json): number => (typeof value === "number" ? value : 0);

const noteOf = (value: Json): Note => ({
	author: textOf(value.author?.username) || "ghost",
	at: timeOf(value.createdAt),
	body: textOf(value.body),
	url: textOf(value.url),
});

/** What GitLab itself writes of a reviewer's verdict. */
const VERDICTS: Record<string, Entry["kind"]> = {
	"approved this merge request": "approved",
	"requested changes": "changes",
};

function entryOf(discussion: Json): Entry[] {
	const notes = list(discussion.notes);
	const id = textOf(discussion.id);
	const [first, ...replies] = notes.filter((note) => note.system !== true);
	if (first === undefined) {
		return notes.slice(0, 1).flatMap((note): Entry[] => {
			const kind = VERDICTS[textOf(note.body)];
			return kind === undefined ? [] : [{ id, kind, ...noteOf(note), body: "", replies: [] }];
		});
	}
	const path = textOf(first.position?.filePath);
	const resolved = discussion.resolvable === true ? { resolved: discussion.resolved === true } : {};
	return [
		{
			id,
			kind: path === "" ? "comment" : "thread",
			...noteOf(first),
			replies: replies.map(noteOf),
			...resolved,
			...(path === "" ? {} : { path, line: count(first.position.newLine ?? first.position.oldLine) }),
		},
	];
}

function reviewOf(merge: Json): "" | "approved" | "changes" {
	const states = list(merge.reviewers).map((each) => textOf(each.mergeRequestInteraction?.reviewState));
	if (states.includes("REQUESTED_CHANGES")) return "changes";
	// `approved` is true as well when nobody needs to approve.
	return merge.approved === true && list(merge.approvedBy).length > 0 ? "approved" : "";
}

/** Whether one is squashed is a choice of its own; the rest is the project's. */
function waysOf(merge: Json): MergeWay[] {
	if (merge.may?.canMerge !== true) return [];
	const [own, other] = merge.squashOnMerge === true ? (["squash", "merge"] as const) : (["merge", "squash"] as const);
	return merge.squashReadOnly === true ? [own] : [own, other];
}

const MERGING: Record<string, NonNullable<Item["pull"]>["merging"]> = {
	MERGEABLE: "ready",
	CHECKING: "unknown",
	UNCHECKED: "unknown",
	PREPARING: "unknown",
};

/** `project` as `mergeQuery` or `issueQuery` asks for it for `me`; `undefined` when it has no such number. */
export function itemOf(ref: MrRef, project: Json, me: string): Item | undefined {
	const value = project?.item;
	if (typeof value?.title !== "string") return undefined;
	const sum = value.diffStatsSummary;
	const open = value.draft === true ? "draft" : "open";
	const opened = value.state === "opened";
	const approved = list(value.approvedBy).some((each) => each.username === me);
	return {
		kind: isIssue(ref) ? "issue" : "pull",
		forge: "gitlab",
		url: ref.url,
		label: labelOf(ref),
		home: textOf(project.webUrl),
		title: value.title,
		state: value.state === "merged" ? "merged" : value.state === "closed" ? "closed" : open,
		author: textOf(value.author?.username) || "ghost",
		at: timeOf(value.createdAt),
		body: textOf(value.description),
		labels: list(value.labels).map((label) => textOf(label.title)),
		entries: list(value.discussions)
			.flatMap(entryOf)
			.sort((a, b) => a.at - b.at),
		older: value.discussions?.pageInfo?.hasPreviousPage === true,
		me,
		mayComment: value.userPermissions?.createNote === true,
		...(isIssue(ref)
			? {}
			: {
					pull: {
						from: textOf(value.sourceBranch),
						into: textOf(value.targetBranch),
						added: count(sum?.additions),
						removed: count(sum?.deletions),
						files: count(sum?.fileCount),
						conflict: value.conflicts === true,
						review: reviewOf(value),
						// Asked for apart.
						checks: [],
						moreChecks: false,
						head: textOf(value.diffHeadSha),
						mayApprove: opened && value.may?.canApprove === true && !approved,
						ways: opened ? waysOf(value) : [],
						merging: opened ? (MERGING[textOf(value.detailedMergeStatus)] ?? "blocked") : "blocked",
						deletes: (value.shouldRemoveSourceBranch ?? value.forceRemoveSourceBranch) === true,
					},
				}),
	};
}

const STATES: Record<string, CheckState> = {
	SUCCESS: "passed",
	FAILED: "failed",
	RUNNING: "running",
	CANCELING: "running",
	MANUAL: "manual",
	CANCELED: "canceled",
	SKIPPED: "skipped",
};

/** `allowed`: it may fail. */
const stateOf = (status: Json, allowed: Json): CheckState => {
	const state = STATES[textOf(status)] ?? "waiting";
	return state === "failed" && allowed === true ? "warned" : state;
};

/** The jobs of an MR's newest pipeline and of the pipelines it started, as `jobsQuery` asks for them. */
export function checksOf(host: string, project: Json): { checks: Check[]; moreChecks: boolean } {
	const pipeline = project?.item?.headPipeline;
	if (typeof pipeline?.status !== "string") return { checks: [], moreChecks: false };
	const link = (path: Json) => (textOf(path) === "" ? "" : `https://${host}${path}`);
	const jobsOf = (each: Json, name: string, group?: string, allowed?: boolean): Check[] => {
		const jobs = list(each.jobs).filter((job) => job.retried !== true);
		// Its jobs can be in a project the person may not see.
		if (jobs.length === 0) {
			return [{ name, group: "", state: stateOf(each.status, allowed), url: link(each.path), log: false }];
		}
		return jobs.map((job) => ({
			name: textOf(job.name),
			group: group ?? textOf(job.stage?.name),
			state: stateOf(job.status, job.allowFailure === true || allowed === true),
			url: link(job.webPath),
			// Jobs that start another pipeline have no page of their own, and no log.
			log: hasRun(stateOf(job.status, false)) && textOf(job.webPath).includes("/-/jobs/"),
		}));
	};
	const children = list(pipeline.downstream).filter((child) => child.sourceJob?.retried !== true);
	const checks = [
		...jobsOf(pipeline, ""),
		...children.flatMap((child) => {
			const name = textOf(child.sourceJob?.name);
			return jobsOf(child, name, name, child.sourceJob?.allowFailure === true);
		}),
	];
	return {
		checks: inOrder(checks),
		moreChecks: [pipeline, ...children].some((each) => each.jobs?.pageInfo?.hasNextPage === true),
	};
}

/** One page of a merge request's files. */
export const filesOf = (files: Json): ChangedFile[] =>
	(Array.isArray(files) ? files : []).map((file: Json) => {
		const patch = textOf(file.diff);
		const { rows } = parseHunks(patch);
		return {
			path: textOf(file.new_path),
			from: textOf(file.old_path),
			status:
				file.new_file === true
					? "added"
					: file.deleted_file === true
						? "removed"
						: file.renamed_file === true
							? "renamed"
							: "changed",
			added: rows.filter((row) => row.kind === "added").length,
			removed: rows.filter((row) => row.kind === "removed").length,
			// GitLab leaves out the hunks of a file that is too large.
			...(rows.length === 0 ? {} : { patch }),
		};
	});
