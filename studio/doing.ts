// What an agent is doing or last said, in one line, out of its conversation as the page holds it. Plain data: the view
// is the server's, so everything in it is read as something that may not be there. The same file in packages/studio, packages/assistants.
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

export type Doing =
	| { readonly kind: "said"; readonly text: string }
	| { readonly kind: "does"; readonly verb: "reading" | "editing" | "running" | "using"; readonly what: string }
	| { readonly kind: "script" };

type Part = { readonly type?: string; readonly text?: string; readonly name?: string; readonly arguments?: unknown };

const VERBS: Readonly<Record<string, "reading" | "editing" | "running">> = {
	read: "reading",
	edit: "editing",
	write: "editing",
	bash: "running",
};

/** The newest thing the agent said or called; `undefined` where it did neither since it was last told something. */
export function doingOf(view: unknown): Doing | undefined {
	for (const parts of answersOf(view))
		for (const part of parts.toReversed()) {
			if (part.type === "text" && part.text?.trim()) return { kind: "said", text: plain(part.text) };
			if (part.type === "toolCall" && part.name !== undefined) return doesOf(part.name, part.arguments);
		}
	return undefined;
}

/** The agent's messages since it was last told something, newest first. */
function* answersOf(view: unknown): Generator<readonly Part[]> {
	const entries = (view as ConversationView | null)?.entries ?? [];
	for (const entry of entries.toReversed()) {
		const message = entry.model?.[0] as { readonly role?: string; readonly content?: unknown } | undefined;
		if (message?.role === "user") return;
		if (message?.role === "assistant" && Array.isArray(message.content)) yield message.content as readonly Part[];
	}
}

function doesOf(name: string, args: unknown): Doing {
	if (name === "codemode") return { kind: "script" };
	const given = (args ?? {}) as { readonly path?: unknown; readonly command?: unknown };
	const what =
		typeof given.path === "string"
			? (given.path.split("/").at(-1) ?? given.path)
			: typeof given.command === "string"
				? (given.command.split("\n")[0] ?? given.command)
				: name.replaceAll(/_+/g, " ");
	return { kind: "does", verb: VERBS[name] ?? "using", what: what.slice(0, 120) };
}

/** The first words of Markdown, its marks taken off. */
export function plain(markdown: string): string {
	return markdown
		.replaceAll(/```[\s\S]*?(```|$)/g, " ")
		.replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replaceAll(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
		.replaceAll(/[*_`~|]+/g, "")
		.replaceAll(/\s+/g, " ")
		.trim()
		.slice(0, 300);
}
