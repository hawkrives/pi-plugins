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

export type PagePart = {
	/** Its name: `<plugin>.<name>`. */
	readonly part: string;
	/** Draws the part below the tasks, which are those of the sessions `tasks`. */
	readonly component: ComponentType<{ readonly tasks: readonly SessionId[] }>;
};

export const PageParts = tasksPlugin.registry<readonly PagePart[], readonly PagePart[]>("page-parts", { version: 1 });

export const TaskParts = tasksPlugin.registry<readonly TaskPart[], readonly TaskPart[]>("task-parts", { version: 1 });
