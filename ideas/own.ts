// What the server, the page and the tests share: what makes an idea, what the new agent is sent, and how text is shown
// so that nothing in it hides. Ported from mosa (rex-orca's src/ideas.rs and src/status.rs).

import { revealed } from "../shared/revealed.ts";
import { type Idea, TEXT_MAX, TITLE_MAX } from "./contract.ts";

export { revealed };

/** How long an opened idea's buttons wait, so that a double tap on the list can't start or end it unread. */
export const ARM_AFTER = 500;

/** A clone's path, the home folder as `~`. */
export const place = (source: string) => revealed(source.replace(/^\/(?:home|Users)\/[^/]+/, "~"));

/** Why `title` and `text` can't be an idea; none: they can. */
export function problem(title: string, text: string): string | undefined {
	if (title === "") return "An idea needs a title.";
	if (title.length > TITLE_MAX) return `The title is over ${TITLE_MAX} characters.`;
	// The task it becomes is named by it.
	if (!/[A-Za-z0-9]/.test(title)) return "The title needs a letter or a digit.";
	if (/\p{Cc}|\p{Zl}|\p{Zp}/u.test(title)) return "The title must be plain text on one line.";
	if (text === "") return "An idea needs a text: what a new agent should do.";
	if (new TextEncoder().encode(text).length > TEXT_MAX) return `The text is over ${TEXT_MAX / 1024} KB.`;
	if (text.includes("\0")) return "The text has a NUL character.";
	return undefined;
}

/** The text as it is kept: without the blank lines before it or the space after. */
export function trimmed(text: string): string {
	return text.replace(/^\n+/, "").trimEnd();
}

/** What two titles are compared by: case and punctuation make no difference. */
export function titleKey(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * The new agent's first prompt. An agent's idea says so, and one that a model wrote anew, because the new agent takes
 * its first prompt as the person's own words.
 */
export function promptOf({ session, by, createdAt, text, rewritten }: Idea): string {
	if (session === "" && !rewritten) return text;
	const day = new Date(createdAt).toISOString().slice(0, 10);
	const who = session === "" ? "the person" : `the agent of session ${JSON.stringify(by)}`;
	const anew = rewritten ? " A model wrote its text anew since, which the person accepted." : "";
	return `This task began as an idea that ${who} recorded on ${day}.${anew} The person chose to start it. Check that it still applies before you change anything.\n\n${text}`;
}
