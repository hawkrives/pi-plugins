// The texts people read, but for what Pi says too: that is said in Pi's own words (`messages` of its Coding, its
// transcript and its layout), which are there in every language of Pi's.
import { studioPlugin } from "./plugin.ts";

export const messages = studioPlugin.messages({
	en: {
		plugins: "Plugins",
		back: "Back",
		goHome: "Go home, and back",
		apps: "Apps",
		goTo: "Go to",
		you: (name: string) => `${name}: profile and settings`,
		profile: "Profile",
		nextWaiting: "Next session that needs you",
		// What the list shows, and what a press on it does.
		shownNone: "Sessions only",
		shownContent: "With documents",
		shownAll: "Everything",
		thingsNone: "Show documents and boards too",
		thingsContent: "Show everything in projects",
		thingsAll: "Show sessions only",
		needs: "Needs you",
		needCount: (n: number) => (n === 1 ? "Needs you" : `${n} need you`),
		working: "Working",
		next: "Next",
		failed: "Failed",
		earlier: "Earlier",
		more: "Show more",
		open: "Open",
		// What can be done with the session shown, from its own name.
		moreActs: "More",
		archived: "Archived",
		undo: "Undo",
		// A chat's foot on a phone, and the switch for the line it leaves out.
		write: "Write a message",
		attachesNothing: "Studio attaches nothing",
		lineShown: "Show model, branch and cost",
		lineShownHint: "Always on in Coding on a desktop",
		thinking: "Thinking",
		reading: (what: string) => `Reading ${what}`,
		editing: (what: string) => `Editing ${what}`,
		running: (what: string) => `Running ${what}`,
		using: (what: string) => `Using ${what}`,
		script: "Running a script",
		// Messages of other sessions, subagents and plugins, each a quiet line.
		quietFrom: (name: string) => `Message from ${name}`,
		quietDone: (name: string) => `${name} finished`,
		quietStopped: (name: string) => `${name} stopped`,
		quietNote: "Note to the agent",
		quietWaits: "waiting",
		quietUpdates: (n: number) => `${n} updates`,
	},
});
