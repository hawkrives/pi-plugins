// The texts people read.

import { mrWatchPlugin } from "./plugin.ts";

export const messages = mrWatchPlugin.messages({
	en: {
		title: "MR watch",
		tickManage: "See watched merge requests",
		tickWork: "Watch merge requests and read them",
		muted: "muted",
		waits: "waited for until it ends",
		others: "Other watched merge requests",
		openSession: "Open session",
		openSessionOf: (request: string) => `Open the session that watches ${request}`,
		refusal: (words: string) => words,
		settings: "MR watch settings",
		commands: (prefix: string) => `Take my ${prefix} comments as instructions`,
		commandsRisk: (prefix: string) =>
			`A comment of yours that starts with ${prefix} goes to the agent that owns the MR, as your own words. Anything that can comment as you can then instruct it, agents on this device with your gh or glab login included.`,
		prefix: "How a command starts",
		save: "Save",
		cancel: "Cancel",
		settingsChanged: (prefix: string) => `Saved elsewhere meanwhile, with ${prefix}. Save again to overwrite it.`,
		loading: "Loading merge requests…",
		cannotLoad: (why: string) => `Merge requests can't be shown: ${why}`,
		ready: "Ready to finish: all of the work has merged.",
		open: "open",
		merged: "merged",
		closed: "closed",
		none: "no pipeline",
		running: "pipeline running",
		passed: "pipeline passed",
		failed: "pipeline failed",
		manual: "waiting at a manual job",
		canceled: "pipeline canceled",
		skipped: "pipeline skipped",
		conflict: "conflict",
		held: "news waits until the session is restored",
		cannotRead: (why: string) => `Can't be read: ${why}`,
		cannotSearch: (words: string) => words,
	},
});
