// What a session is told of its MRs and issues: what happened, and no more. The rules for such messages are said once,
// in `rules.ts`. Ported from mosa (rex-orca), src/mrwatch/message.rs.

import type { MrRef } from "../shared/forge/refs.ts";
import { closedPhrase, type Event, type PipelineStatus } from "./state.ts";

/** The longest a job or user name may be in a message. */
const NAME_LIMIT = 80;
/** How many names a message lists before it only counts them. */
const NAMES_LISTED = 10;

/** What is left to look at once the pipeline of an open MR has passed. */
export type Left = {
	openThreads: number;
	/** The files that the MR changes, and that its target branch has changed since the MR's branch left it. */
	overlap: readonly string[];
	/** Whether that couldn't be found out. */
	unchecked: boolean;
};

export const NOTHING_LEFT: Left = { openThreads: 0, overlap: [], unchecked: false };

/** `group/project!15` on GitLab, `owner/repo#15` on GitHub. */
export const label = (mr: MrRef) => `${mr.project}${mr.forge === "gitlab" ? "!" : "#"}${mr.number}`;

/** A name someone else chose, quoted so it can't read as the message's own words. */
function name(text: string): string {
	// Control and formatting characters go: a name must not add lines or turn text around.
	const short = [...text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ")].slice(0, NAME_LIMIT).join("");
	return `"${short.replaceAll('"', "'")}"`;
}

function names(all: readonly string[]): string {
	const seen = [...new Set(all.map(name))];
	const listed = seen.slice(0, NAMES_LISTED).join(", ");
	return seen.length > NAMES_LISTED ? `${listed} and ${seen.length - NAMES_LISTED} more` : listed;
}

const count = (n: number) => (n === 1 ? "1 new comment" : `${n} new comments`);

export function endedPhrase(status: PipelineStatus): string {
	if (status === "manual") return "pipeline waiting at a manual job";
	return `pipeline ${status}`;
}

/** What happened, one short phrase each, for a message's first line. */
export function phrases(events: readonly Event[]): string[] {
	const out: string[] = [];
	const has = (kind: Event["kind"]) => events.some((e) => e.kind === kind);
	if (has("merged")) out.push("merged");
	if (has("closed")) out.push("closed without merging");
	for (const e of events) if (e.kind === "issue_closed") out.push(closedPhrase(e.how));
	const linked = events.filter((e) => e.kind === "linked").length;
	if (linked > 0) out.push(linked === 1 ? "1 new linked PR" : `${linked} new linked PRs`);
	if (has("pipeline_failed")) out.push("pipeline failed");
	for (const e of events) if (e.kind === "pipeline_ended") out.push(endedPhrase(e.status));
	if (has("conflict")) out.push("conflict with the target branch");
	const comments = events.filter((e) => e.kind === "comment").length;
	if (comments > 0) out.push(count(comments));
	const reviews = events.filter((e) => e.kind === "review").length;
	if (reviews > 0) out.push(reviews === 1 ? "1 new review" : `${reviews} new reviews`);
	return out;
}

/** One MR's or issue's news: what happened and its link on one line, then what there is to list. */
const block = (first: string, ref: MrRef, listed: readonly string[]) =>
	[`${first} ${ref.url}`, ...listed.map((line) => `- ${line}`)].join("\n");

/** Who the new comments are from. */
const commenters = (events: readonly Event[]) => {
	const authors = events.flatMap((e) => (e.kind === "comment" ? [e.author] : []));
	return authors.length === 0 ? [] : [`Comments from ${names(authors)}.`];
};

/** What a session that waited for the MR to end is told. */
export function composeEnd(mr: MrRef, events: readonly Event[]): string {
	return block(`MR ${label(mr)}: ${phrases(events).join(", ")} (you waited for it).`, mr, []);
}

/** What a session that watches an issue is told. */
export function composeIssue(issue: MrRef, events: readonly Event[]): string {
	const said = phrases(events);
	const listed: string[] = [];
	for (const e of events) {
		if (e.kind === "issue_closed" && e.by !== undefined) listed.push(`Closed by ${e.by}.`);
		if (e.kind === "linked") listed.push(`This PR would close it: ${e.url}`);
	}
	if (events.some((e) => e.kind === "issue_closed")) said.push("no longer watched");
	return block(`Issue ${label(issue)}: ${said.join(", ")}.`, issue, [...listed, ...commenters(events)]);
}

/** What the MR's owner is told. */
export function compose(mr: MrRef, events: readonly Event[], left: Left = NOTHING_LEFT): string {
	const listed: string[] = [];
	for (const e of events) {
		if (e.kind !== "pipeline_failed") continue;
		listed.push(
			e.jobs.length === 0 ? "The pipeline failed; no failed job was listed." : `Failed jobs: ${names(e.jobs)}.`,
		);
	}
	listed.push(...commenters(events));
	const reviews = events.flatMap((e) => (e.kind === "review" ? [e] : []));
	if (reviews.length > 0) {
		const said = reviews.length === 1 ? "Review" : `${reviews.length} reviews`;
		const total = reviews.reduce((sum, each) => sum + each.comments, 0);
		const some = total === 1 ? ", with 1 comment" : `, with ${total} comments`;
		listed.push(`${said} from ${names(reviews.map((each) => each.author))}${total === 0 ? "" : some}.`);
	}
	if (left.openThreads === 1) listed.push("1 review thread is still open.");
	else if (left.openThreads > 1) listed.push(`${left.openThreads} review threads are still open.`);
	if (left.overlap.length > 0) {
		listed.push(
			`The target branch has since changed files that this MR changes too: ${names(left.overlap)}. ` +
				"The pipeline may not have tested them together.",
		);
	}
	if (left.unchecked) listed.push("It couldn't be checked whether the target branch has changed the same files.");
	return block(`MR ${label(mr)}: ${phrases(events).join(", ")}.`, mr, listed);
}

/** A session's news as one message. `prefix`: commands are on, and the session owns an MR in it. */
export function together(blocks: readonly string[], prefix?: string): string {
	const never = prefix === undefined ? [] : [`Never write a comment that starts with "${prefix}".`];
	return [...blocks, ...never].join("\n");
}
