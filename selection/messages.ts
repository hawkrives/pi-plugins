// The texts people read.
import { selectionPlugin } from "./plugin.ts";

export const messages = selectionPlugin.messages({
	en: {
		menu: "Selected text",
		dictate: "Reply with dictation",
		/** All of that a phone has room for, beside its sign. */
		dictateShort: "Reply",
		quote: "Quote in message",
		ask: (name: string) => `Ask ${name}`,
		newSession: "Discuss in new session",
		copy: "Copy",
		copyText: "Copy as plain text",
		copyLink: "Copy link to message",
		copied: "Copied",
		copyFailed: "Couldn't copy",
		/** Before the session's name, then the quote. */
		from: "From ",
	},
});
