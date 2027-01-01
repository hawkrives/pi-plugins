// The commands that go on in the background, kept with the session.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, defineDoc, type TaskId } from "@earendil-works/pi-roam/v1/worker";
import { backgroundingPlugin } from "./plugin.ts";

export type Command = {
	readonly id: string;
	/** Names its folder on its machine (`shell.ts`). */
	readonly key: string;
	readonly command: string;
	readonly folder: string;
	/** Where the agent worked as it started it: which machine it runs on. */
	readonly location: Location;
	readonly log: string;
	/** The conversation that started it, which hears of it. */
	readonly conversation: ConversationId;
	/** When it started, in epoch ms. */
	readonly startedAt: number;
	checkIns: boolean;
	/** The agent stops it: its end is no news. */
	stopping: boolean;
	/** The `wait` calls of the conversation that started it. While one is under way, the end is its to tell. */
	waits: TaskId[];
	/** Such a call has told the end. */
	told: boolean;
};

export const CommandsDoc = defineDoc<{ commands: { [id: string]: Command } }>({
	kind: backgroundingPlugin.id("commands"),
	// Raise it only if you must. A `bash` call under way in an update runs the old code to its end, can't store its command
	// then, and fails: the command goes on with nobody to tell of its end. The watcher hands over (`Sources.replaced`).
	version: 2,
	scope: "session",
	initial: () => ({ commands: {} }),
	// 0.1.0 (version 1) knew no waits.
	migrate: (old) => {
		const { commands } = old as { commands: { [id: string]: Omit<Command, "waits" | "told"> } };
		return {
			commands: Object.fromEntries(
				Object.entries(commands).map(([id, command]) => [id, { ...command, waits: [], told: false }]),
			),
		};
	},
	// Small, and changed a few times per command.
	checkpointWhen: () => true,
});
