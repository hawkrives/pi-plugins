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
