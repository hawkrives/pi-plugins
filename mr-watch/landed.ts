// Tells tasks which commits a squash merge already put on a default branch.

import { projectOf, runner } from "../shared/forge/device.ts";
import type { MergedWork } from "../tasks/contract.server.ts";
import { forgeOf } from "./device.ts";

/**
 * The heads of the MRs from the task's branch that merged into the default branch. Tasks takes a bookmark away only when
 * such a head holds all its work, so an older MR of a reused branch name does no harm.
 */
export const landed: MergedWork = {
	async heads(env, repo, context) {
		const project = await projectOf(env, repo.source, context);
		if (project === undefined) return [];
		const forge = await forgeOf(env, project.host, context);
		const run = runner(env, forge.kind, project.host, context);
		const [answer] = await forge.find(run, project.host, [{ project: project.project, branch: repo.bookmark }]);
		if (answer === undefined || "error" in answer) return [];
		return answer.value.flatMap((mr) => (mr.lifecycle === "merged" && mr.intoDefault ? [mr.head] : []));
	},
};
