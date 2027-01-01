// The texts people read. What the agents read is in `words.ts`.

import { backgroundingPlugin } from "./plugin.ts";

export const messages = backgroundingPlugin.messages({
	en: {
		kindTitle: "Backgrounding",
		toolsNote: "Agents can look after the commands that they left running in the background.",
		toolsHidden:
			"Disabled here: agents here and below can't look after their background commands. Long commands still move to the background.",
		toolList: "List background commands",
		toolWait: "Wait for a command to end",
		toolStop: "Stop a command",
		toolCheckIns: "Turn a command's check-ins on or off",
	},
});
