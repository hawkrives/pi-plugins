// What other plugins' pages add to the Tasks page: a part under each task.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";
import { tasksPlugin } from "./plugin.ts";

export type TaskPart = {
	/** Its name: `<plugin>.<name>`. */
	readonly part: string;
	/** Draws the part under the task whose session is `session`. */
	readonly component: ComponentType<{ readonly session: SessionId }>;
};

export const TaskParts = tasksPlugin.registry<readonly TaskPart[], readonly TaskPart[]>("task-parts", { version: 1 });
