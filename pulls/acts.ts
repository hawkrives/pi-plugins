// What a person does to one on its forge: comment, approve, and merge.

import { act, type Run } from "../shared/forge/forge.ts";
import { type ForgeKind, isIssue, type MrRef } from "../shared/forge/refs.ts";
import type { Item, MergeWay } from "./contract.ts";

/** What is done to one. `head`: the commit it must stand at, which the forge checks as well. */
export type Acts = {
	comment(body: string): Promise<void>;
	approve(head: string): Promise<void>;
	merge(head: string, way: MergeWay): Promise<void>;
};

export const ACTS: Record<ForgeKind, (run: Run, ref: MrRef) => Acts> = {
	github: (run, { host, project, number }) => {
		const repo = `repos/${project}`;
		return {
			// To GitHub a pull request is an issue too, and its comments are the issue's.
			comment: (body) => act(run, "gh", host, "POST", `${repo}/issues/${number}/comments`, { body }),
			approve: (head) =>
				act(run, "gh", host, "POST", `${repo}/pulls/${number}/reviews`, { event: "APPROVE", commit_id: head }),
			merge: (head, way) =>
				act(run, "gh", host, "PUT", `${repo}/pulls/${number}/merge`, { sha: head, merge_method: way }),
		};
	},
	gitlab: (run, ref) => {
		const kind = isIssue(ref) ? "issues" : "merge_requests";
		const at = `projects/${encodeURIComponent(ref.project)}/${kind}/${ref.number}`;
		return {
			comment: (body) => act(run, "glab", ref.host, "POST", `${at}/notes`, { body }),
			approve: (head) => act(run, "glab", ref.host, "POST", `${at}/approve`, { sha: head }),
			merge: (head, way) =>
				act(run, "glab", ref.host, "PUT", `${at}/merge`, { sha: head, squash: String(way === "squash") }),
		};
	},
};

/**
 * Why `item`, as it is now, can't be approved, or merged in this `way`. It is asked before the forge is: GitHub lets an
 * administrator merge past its rules, and a press here must not.
 */
export function refusalOf({ pull }: Item, head: string, way?: MergeWay): string | undefined {
	if (pull === undefined) return "This is an issue.";
	if (pull.head !== head) return "It has new commits since you read it. Refresh, and look at them first.";
	if (way === undefined) return pull.mayApprove ? undefined : "You can't approve this, or already have.";
	if (!pull.ways.includes(way)) return "You can't merge this, or not in this way.";
	if (pull.merging === "unknown")
		return "The forge is still working out whether it can be merged. Try again in a moment.";
	return pull.merging === "ready" ? undefined : "The forge's rules don't allow merging it now.";
}
