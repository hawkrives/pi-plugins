// What other plugins' pages add to the Tasks page: a part under each task.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { tasksPlugin } from "./plugin.ts";

export type TaskPart = {
	/** Its name: `<plugin>.<name>`. */
	readonly part: string;
	/** Draws the part under the task whose session is `session`. */
	readonly component: ComponentType<{ readonly session: SessionId }>;
};

export const TaskParts = tasksPlugin.registry<readonly TaskPart[], readonly TaskPart[]>("task-parts", { version: 1 });

/** The task a person asked to finish; a new object each time. */
export type AskedFinish = {
	readonly session: SessionId;
	readonly name: string;
	/** Nothing is finished before the person has seen what would be left and pressed again. */
	readonly review?: true;
};
/** Set it, and the sheet that finishes the task opens over whatever page shows. */
export const AskedFinishSlot = plugin(tasksPlugin.name).pageSlot<AskedFinish | undefined>("finishing", {
	initial: undefined,
});
