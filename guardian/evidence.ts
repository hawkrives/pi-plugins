// What the checking model is told besides the call: what people wrote, the agent's earlier calls and the standing
// instructions. Nothing an agent said, and no result of a tool: an agent that talked itself into something, or a page
// that told it to, would sway the check the same way. That is how Claude Code's auto mode does it too.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord, Message } from "@earendil-works/pi-roam/v1/worker";

export type Evidence = { readonly role: "user" | "tool_call"; readonly text: string };

const CALLS = 40;
const CALL_CHARS = 600;
const MESSAGE_CHARS = 8_000;
/** Of everything people said. */
const PEOPLE_CHARS = 60_000;

/** A long message's start and end: what it is about, and what is asked last. */
function shortened(text: string): string {
	if (text.length <= MESSAGE_CHARS) return text;
	const half = MESSAGE_CHARS / 2;
	return `${text.slice(0, half)}\n[… cut …]\n${text.slice(-half)}`;
}

/** What one stored entry tells, in order. `pending`: the call being judged, which is no earlier one. */
export function evidenceOf(entry: EntryRecord, pending?: string): Evidence[] {
	return (entry.model ?? []).flatMap((message): Evidence[] => {
		if (message.role === "user") {
			if (inputAuthor(entry)?.kind !== "person") return [];
			const parts = typeof message.content === "string" ? [] : saidParts(message.content, entry);
			const text = parts.map((part) => (part.type === "text" ? part.text : "[image]")).join("\n");
			return text.trim() === "" ? [] : [{ role: "user", text: shortened(text) }];
		}
		if (message.role !== "assistant") return [];
		return message.content.flatMap((part): Evidence[] =>
			part.type === "toolCall" && part.id !== pending
				? [{ role: "tool_call", text: `${part.name} ${JSON.stringify(part.arguments)}`.slice(0, CALL_CHARS) }]
				: [],
		);
	});
}

/** What is told of `newestFirst`, oldest first: the latest calls, and all that people said as far as it fits. */
export function fitting(newestFirst: readonly Evidence[]): Evidence[] {
	let calls = CALLS;
	let chars = PEOPLE_CHARS;
	return newestFirst
		.filter(({ role, text }) => {
			if (role === "tool_call") return calls-- > 0;
			chars -= text.length;
			return chars >= 0;
		})
		.reverse();
}

const FILES = /<project_instructions path="[^"]*">\n[\s\S]*?\n<\/project_instructions>/g;

/** The AGENTS.md files in the prompt in effect: each system message replaces the sections it names. */
export function standingInstructions(messages: readonly Message[]): string {
	const sections = new Map<string, string>();
	for (const message of messages) {
		if (message.role !== "system") continue;
		for (const [key, text] of Object.entries(message.sections ?? {})) {
			if (text === null) sections.delete(key);
			else sections.set(key, text);
		}
	}
	return [...sections.values()].flatMap((text) => text.match(FILES) ?? []).join("\n");
}

/** What the model is asked. Each record is one line of JSON, so that no text can pass for another record. */
export function requestText(
	instructions: string,
	evidence: readonly Evidence[],
	call: { readonly tool: string; readonly text: string },
): string {
	return [
		`The user's standing instructions:\n${instructions || "(none)"}`,
		`Conversation (what the user wrote, and the agent's earlier tool calls):\n${evidence.map((each) => JSON.stringify(each)).join("\n")}`,
		`Pending call:\n${JSON.stringify(call)}`,
	].join("\n\n");
}
