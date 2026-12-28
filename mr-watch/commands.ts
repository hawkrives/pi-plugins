// `/mosa` comments: the person's own comment on their MR, sent to its owner as their words. Ported from mosa
// (rex-orca), src/mrwatch/state.rs.

import type { Comment } from "./state.ts";

/** Off until a person turns it on; `since` and `by` say when and who. */
export type Commands = {
	on: boolean;
	/** How a comment starts that is an order. */
	prefix: string;
	since: number;
	person: string;
	name: string;
};

export const NO_COMMANDS: Commands = { on: false, prefix: "/mosa", since: 0, person: "", name: "" };

/** A command that waits to reach the MR's owner. */
export type Order = { id: string; url: string; text: string; at: number; retryAt: number };

/**
 * The order in a comment, if it is one. Other members of a project can edit the person's comments, so one they may have
 * changed doesn't count.
 */
export function orderIn(comment: Comment, prefix: string): string | undefined {
	if (comment.writer !== "me" || comment.edited === true) return undefined;
	const said = comment.said ?? "";
	if (!said.startsWith(prefix)) return undefined;
	const rest = said.slice(prefix.length);
	const order = rest.trim();
	return /^\s/.test(rest) && order !== "" ? order : undefined;
}

/** What is typed into the owner's session. */
export const orderText = (order: Order, prefix: string) => `My ${prefix} comment on ${order.url}:\n\n${order.text}`;
