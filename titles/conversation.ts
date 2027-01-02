// What of a conversation a title is read from, and the name Pi Roam itself gives a session from its first message.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { SAID_MAX } from "./contract.ts";

/** `text`'s first `max` characters, never half of one. */
function cut(text: string, max: number): string {
	const end = /[\uD800-\uDBFF]/.test(text[max - 1] ?? "") ? max - 1 : max;
	return text.slice(0, end);
}

/**
 * The name Pi Roam gives a session whose first message said `said` (the sessions plugin's `nameFrom`, which no plugin
 * can import). A session still so named was named by nobody.
 */
export function cutName(said: string): string {
	return cut(said.replace(/[\s\p{Cc}]+/gu, " ").trim(), 100).trimEnd();
}

type Part = { readonly type: string; readonly text?: string };

const textOf = (parts: readonly Part[]) =>
	parts
		.flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : []))
		.join("\n")
		.trim();

/** What `entry` says: an input's own words, or an answer that ends its turn; `""` for anything else. */
export function saidIn(entry: EntryRecord): { readonly role: "person" | "agent"; readonly text: string } | undefined {
	const message = entry.model?.[0];
	if (message === undefined) return undefined;
	let text = "";
	if (message.role === "user" && inputAuthor(entry) !== undefined && typeof message.content !== "string") {
		text = saidParts<Part>(message.content, entry)[0]?.text ?? "";
	} else if (message.role === "assistant" && message.stopReason === "stop") {
		text = textOf(message.content);
	}
	if (text === "") return undefined;
	return { role: message.role === "user" ? "person" : "agent", text: cut(text, SAID_MAX) };
}
