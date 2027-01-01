// The texts people read.

import { dreamingPlugin } from "./plugin.ts";

export const messages = dreamingPlugin.messages({
	en: {
		title: "Dreaming",
		tickManage: "Set up and run dreaming",
		requestTitle: "Memory proposals",
		loading: "Loading dreaming…",
		about: "Once a night, reads what is new in the sessions of the places you tick and proposes what is worth remembering to Memento. You approve each proposal in Memento's editor.",
		on: "Dream every night",
		onHint: "Sessions are read from when you turn this on. Older history isn't.",
		time: "Starts",
		timeHint: "Server's time. Waits until no session has worked for 10 minutes.",
		tellAt: "Tell me in the Inbox at",
		limit: "Most proposals a night",
		model: "Model",
		noModel: "Choose a model to run a night.",
		places: "Places read",
		placesHint:
			"A session is read when it is right in a ticked place. Places inside it, and new places, need their own tick.",
		placesNone: "No places yet.",
		memento: "Memento",
		mementoUrl: "MCP address",
		tokenFile: "Token file on the server",
		editorUrl: "Editor address",
		editorHint: "Left empty, the MCP address's host.",
		leaves: "What leaves this machine",
		leavesText:
			"To the chosen model's provider: what you typed in ticked places and the agents' answers there, session names, the Memento pages found, and titles of waiting and rejected proposals. Never tool results, thinking or attached files. Secrets known by their form are hidden; a plain password written in a sentence is not, so it gets through.",
		save: "Save",
		discard: "Discard changes",
		changed: "These settings changed elsewhere since you began editing. Saving replaces them.",
		saved: "Saved",
		run: "Run now",
		preview: "Preview",
		runHint: "Both call the model, which costs money. A preview proposes nothing and keeps what it read.",
		running: "Running a night…",
		previewing: "Working out a preview…",
		queued: (count: number) => `${count} ${count === 1 ? "message" : "messages"} waiting to be read`,
		previewTitle: "Preview",
		previewNone: "It would propose nothing.",
		previewEmpty: "Nothing new to read.",
		found: (facts: number) => (facts === 1 ? "The fact it found" : `The ${facts} facts it found`),
		foundNone: (messages: number) =>
			`The model found no lasting fact in ${messages} ${messages === 1 ? "message" : "messages"}.`,
		newPage: "New page",
		changePage: "Change",
		nights: "Last nights",
		noNights: "No night has run yet.",
		nothing: "Nothing new",
		failed: "Failed",
		proposed: (count: number) => (count === 0 ? "No proposals" : `${count} proposed`),
		read: (messages: number, facts: number) =>
			`${messages} ${messages === 1 ? "message" : "messages"} read, ${facts} ${facts === 1 ? "fact" : "facts"}`,
		spent: (input: number, output: number, cost: string) => `${input} tokens in, ${output} out, $${cost}`,
		dropped: (count: number) => `${count} left out by the checks`,
		open: "Open Memento",
		done: "Done",
		waiting: (count: number) =>
			`${count} memory ${count === 1 ? "proposal waits" : "proposals wait"} for your review.`,
	},
});
