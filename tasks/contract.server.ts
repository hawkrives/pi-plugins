// What other plugins' server code adds to tasks: work that has landed by a way jj can't see, such as a squash merge.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { TaskRepo } from "./contract.ts";
import { tasksPlugin } from "./plugin.ts";

export type MergedWork = {
	/**
	 * The commits (git's full ids) whose work the default branch of `repo`'s clone holds, though they aren't in it.
	 * Finishing takes them as it takes the default branch's own. Answer none when unsure.
	 */
	heads(env: ExecutionEnv, repo: TaskRepo, context: Context): Promise<readonly string[]>;
};

export const MergedWorkSources = tasksPlugin.registry<readonly MergedWork[], readonly MergedWork[]>("merged-work", {
	version: 1,
});
