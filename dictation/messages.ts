// The texts people read.

import { dictationPlugin } from "./plugin.ts";

export const messages = dictationPlugin.messages({
	en: {
		title: "Dictation",
		tickRead: "See the sign-in",
		tickManage: "Sign in and dictate",
		claude: "Claude",
		start: "Dictate",
		stop: "Stop dictating",
		listening: "Listening…",
		writing: "Writing…",
		signedIn: "Signed in to Claude for dictation.",
		signOut: "Sign out",
		noMic: "Couldn't use the microphone. Allow it for this site, which must be on HTTPS or localhost.",
		signInAgain: "The Claude sign-in no longer works. Sign out in Dictation, then sign in again.",
		unreachable: "Claude's speech to text didn't answer. It's undocumented and may have changed.",
		ended: "The dictation ended. Start again.",
	},
});
