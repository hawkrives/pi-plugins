// The texts people read: the refusals of jj's commands.

import { jjPlugin } from "./plugin.ts";

/** The plugin's texts, by key. */
export const messages = jjPlugin.messages({
	en: {
		failed: (words: string) => `Jujutsu failed: ${words}`,
		badRevision: "This range isn't part of the repository's revisions now: refresh.",
	},
});
