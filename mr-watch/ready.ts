// Whether a task's work has merged, by what its repositories hold and what the forge says merged. Ported from mosa
// (rex-orca), src/merge.rs.

/**
 * `no_work`: no work outside the default branch and no merged MR: it says nothing either way. `merged`: a merged MR
 * covers the work.
 */
export type RepoMerge = "no_work" | "merged" | "not_merged";

/**
 * One repository's work. `heads` are those of the MRs from the task's branch that merged into the default branch.
 * `beyond(heads)` says whether the workspace holds work that neither the default branch nor those heads do.
 */
export async function repoMerge(
	heads: readonly string[],
	beyond: (heads: readonly string[]) => Promise<boolean>,
): Promise<RepoMerge> {
	if (await beyond([])) return heads.length > 0 && !(await beyond(heads)) ? "merged" : "not_merged";
	return heads.length > 0 ? "merged" : "no_work";
}

/** A task is ready once something of it merged and nothing is left unmerged. */
export const isReady = (repos: readonly RepoMerge[]) => repos.includes("merged") && !repos.includes("not_merged");
