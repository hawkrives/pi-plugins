// The commands that go on in the background, kept with the session.

import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, defineDoc } from "@earendil-works/pi-roam/v1/worker";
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
};

export const CommandsDoc = defineDoc<{ commands: { [id: string]: Command } }>({
	kind: backgroundingPlugin.id("commands"),
	version: 1,
	scope: "session",
	initial: () => ({ commands: {} }),
	// Small, and changed a few times per command.
	checkpointWhen: () => true,
});
