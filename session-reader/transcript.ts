// What of another session's entries an agent is given: what was said to it and by it, the tools it called and what they
// answered, each cut short. Never thinking, nor what a mention or a chat added to an input.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Item } from "./contract.ts";

/** The most characters kept of one message or tool result: its start and its end. */
export const TEXT_MAX = 2000;
/** The most characters kept of one tool call's arguments. */
export const ARGS_MAX = 500;

function cut(text: string, max: number): string {
	if (text.length <= max) return text;
	const half = max / 2;
	return `${text.slice(0, half)}\n[… ${text.length - max} characters left out …]\n${text.slice(-half)}`;
}

const textOf = (content: string | readonly unknown[]) =>
	typeof content === "string"
		? content
		: content
				.flatMap((part) => {
					const { type, text } = part as { type?: string; text?: string };
					return type === "text" && typeof text === "string" ? [text] : [];
				})
				.join("\n")
				.trim();

/** `entry` as an agent reads it, in the order it was said; empty for one with nothing to say. */
export function shown(entry: EntryRecord): Item[] {
	const message = entry.model?.[0];
	if (message === undefined) return [];
	const items: Item[] = [];
	const add = (from: Item["from"], name: string, text: string, max = TEXT_MAX) => {
		if (text !== "") items.push({ entry: entry.id, at: message.timestamp, from, name, text: cut(text, max) });
	};
	const author = inputAuthor(entry);
	if (author !== undefined && message.role === "user") {
		const said = typeof message.content === "string" ? message.content : saidParts(message.content, entry);
		add(author.kind, author.name, textOf(said));
	} else if (message.role === "assistant") {
		add("assistant", "", textOf(message.content));
		for (const part of message.content) {
			if (part.type === "toolCall") add("call", part.name, JSON.stringify(part.arguments), ARGS_MAX);
		}
	} else if (message.role === "toolResult") {
		add(message.isError ? "failed" : "result", message.toolName, textOf(message.content));
	}
	return items;
}
