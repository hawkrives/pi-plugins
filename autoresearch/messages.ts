// The texts people read. What the agents read is in `words.ts`.

import { autoresearchPlugin } from "./plugin.ts";

export const messages = autoresearchPlugin.messages({
	en: {
		title: "Autoresearch",
		toolsNote:
			"Ask an agent to improve something a script can measure. It tries changes one by one, and keeps what is better.",
		toolsHidden: "Disabled here: agents here and below can't run experiments.",
		toolStart: "Start an experiment",
		toolRun: "Measure a change, and keep or undo it",
		toolStatus: "Look at an experiment",
		toolFinish: "Finish an experiment",
	},
});
