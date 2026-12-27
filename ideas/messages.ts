// The texts people read.

import { ideasPlugin } from "./plugin.ts";

export const messages = ideasPlugin.messages({
	en: {
		title: "Ideas",
		tickManage: "Read, add, start and drop ideas",
		tickWork: "List and record ideas",
		add: "New idea",
		name: "Title",
		text: "What should the agent do?",
		textHint: "Write it for an agent that has seen no conversation.",
		repos: "Repositories",
		filter: "Filter repositories",
		save: "Save",
		cancel: "Cancel",
		none: "No ideas yet.",
		several: "Several repositories",
		noRepo: "No repository",
		old: (count: number) => `${count} older than 60 days`,
		ended: (count: number) => `${count} started or dropped`,
		you: (name: string) => `from ${name}`,
		agent: (name: string) => `from the agent of ${name}`,
		sent: "What the new agent is sent",
		escaped: "Hidden characters are shown as codes such as \\u{200b}.",
		start: "Start task",
		starting: "Fetching the repositories and making workspaces…",
		changed: "This idea changed since you opened it. Read it again, then start it.",
		edit: "Edit",
		drop: "Drop",
		restore: "Restore",
		started: "Started",
		dropped: "Dropped",
		open: "Open task",
		gone: "This idea is gone.",
		failed: (words: string) => words,
	},
});
