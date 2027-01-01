// What of a transcript is read: what a person typed, and the agents' written answers. Never tool results, thinking,
// expanded mentions, other people's chat, or inputs from agents, plugins and widgets.

import { INPUT_ENTRY, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";

/** The most characters kept of one message: its start and its end. */
export const MESSAGE_MAX = 8000;

export type Said = {
	readonly entry: number;
	readonly role: "person" | "agent";
	/** The person who typed it; `""` for an agent. */
	readonly person: string;
	readonly at: number;
	readonly text: string;
};

function cut(text: string): string {
	if (text.length <= MESSAGE_MAX) return text;
	return `${text.slice(0, MESSAGE_MAX / 2)}\n[…]\n${text.slice(-MESSAGE_MAX / 2)}`;
}

const textOf = (parts: readonly unknown[]) =>
	parts
		.flatMap((part) => {
			const { type, text } = part as { type?: string; text?: string };
			return type === "text" && typeof text === "string" ? [text] : [];
		})
		.join("\n")
		.trim();

/**
 * `entry` as it is read, or `undefined`. `topLevel`: of a conversation no task owns, so its answers are to the person
 * and not a subagent's report.
 */
export function said(entry: EntryRecord, topLevel: boolean): Said | undefined {
	const message = entry.model?.[0];
	if (message === undefined) return undefined;
	const made = (role: Said["role"], person: string, text: string): Said | undefined =>
		text === "" ? undefined : { entry: entry.id, role, person, at: message.timestamp, text: cut(text) };
	if (entry.kind === INPUT_ENTRY && message.role === "user") {
		const author = (entry.data as { author?: { kind?: string; person?: string } } | undefined)?.author;
		if (author?.kind !== "person" || author.person === undefined || typeof message.content === "string")
			return undefined;
		return made("person", author.person, textOf(saidParts(message.content, entry)));
	}
	// An answer that ends its turn: what an agent says between tool calls is narration.
	if (entry.kind === "pi.assistant" && message.role === "assistant" && topLevel && message.stopReason === "stop") {
		return made("agent", "", textOf(message.content));
	}
	return undefined;
}
