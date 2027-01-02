// What is known about a merge or pull request, and what changed between two looks. Ported from mosa (rex-orca),
// src/mrwatch/state.rs.

export type Lifecycle = "open" | "merged" | "closed";

/**
 * `running`: still going, or not started. `manual`: waiting for someone to start a manual job.
 */
export type PipelineStatus = "running" | "passed" | "failed" | "manual" | "canceled" | "skipped";

export type Job = { name: string; url: string };

export type Pipeline = {
	/** GitLab's pipeline id, or the head commit on GitHub. */
	id: string;
	status: PipelineStatus;
	/** Failed jobs, leaving out those allowed to fail and those retried. */
	failedJobs: Job[];
	/** How it last ended, kept while it runs again, so that ending the same way twice is news once. */
	lastOutcome?: PipelineStatus;
};

/** Who wrote a comment, as far as waking an agent goes. `agent`: an agent posting from the person's account. */
export type Writer = "me" | "agent" | "bot" | "other";

export type Comment = {
	id: string;
	author: string;
	writer: Writer;
	/** Milliseconds since the epoch. */
	at: number;
	/** For a bot's review that found something: how many inline comments it has, which may be 0. */
	findings?: number;
	/** What it says, and its link: only for showing, never stored. */
	body?: string;
	url?: string;
	/** Its own text, without a review's comments on lines, and whether someone else may have changed it: never stored. */
	said?: string;
	edited?: boolean;
};

/** Why an issue was closed, as GitHub records it. */
export type CloseReason = "completed" | "not_planned" | "duplicate" | "unstated";

/** A PR that closes an issue when it merges. */
export type LinkedPr = { url: string; open: boolean; merged: boolean };

/** What an issue has that an MR doesn't. */
export type Issue = {
	/** Set once it is closed, */
	how?: CloseReason;
	/** by this PR, if one did. */
	by?: string;
	linked: LinkedPr[];
};

export type MrState = {
	/** GitLab's global ids of the MR and its project, for subscriptions. */
	gitlab?: { mr: string; project: string };
	/** Set when this is an issue: its `lifecycle` is then `open` or `closed`. */
	issue?: Issue;
	lifecycle: Lifecycle;
	/** Left out while the forge is still working it out. */
	conflict?: boolean;
	approved: boolean;
	/** The newest comments, oldest first. */
	comments: Comment[];
	pipeline?: Pipeline;
	/** How many review threads nobody has resolved. */
	openThreads: number;
};

export type Event =
	| { kind: "pipeline_failed"; pipeline: string; jobs: string[] }
	/** It passed, or stopped without passing or failing. */
	| { kind: "pipeline_ended"; pipeline: string; status: PipelineStatus }
	| { kind: "comment"; author: string }
	/** A bot's review found something. */
	| { kind: "review"; author: string; comments: number }
	| { kind: "conflict" }
	| { kind: "merged" }
	| { kind: "closed" }
	| { kind: "issue_closed"; how: CloseReason; by?: string }
	/** An open PR that would close the issue was linked. */
	| { kind: "linked"; url: string };

export const closedPhrase = (how: CloseReason) =>
	({
		completed: "closed as completed",
		not_planned: "closed as not planned",
		duplicate: "closed as a duplicate",
		unstated: "closed",
	})[how];

export const NOTHING_SEEN: MrState = { lifecycle: "open", approved: false, comments: [], openThreads: 0 };

/** How an agent's comments from the person's account start. */
export const AGENT_MARK = "🤖 *Written by ";

export function writerOf(author: string, bot: boolean, me: string, body: string): Writer {
	if (bot) return "bot";
	if (author !== me) return "other";
	return body.trimStart().startsWith(AGENT_MARK) ? "agent" : "me";
}

/** How it ended; `undefined` while it runs. One failed job settles it, even while others run. */
export function outcome(p: Pipeline): PipelineStatus | undefined {
	if (p.status === "failed" || p.failedJobs.length > 0) return "failed";
	return p.status === "running" ? undefined : p.status;
}

/** How `pipeline` ended, by the looks up to `state`. */
function lastOutcome(state: MrState, pipeline: string): PipelineStatus | undefined {
	const p = state.pipeline;
	return p?.id === pipeline ? (outcome(p) ?? p.lastOutcome) : undefined;
}

/** `next` with what this look couldn't tell filled in from the last one. */
export function settle(old: MrState, next: MrState): MrState {
	const settled: MrState = { ...next };
	const conflict = next.conflict ?? old.conflict;
	if (conflict !== undefined) settled.conflict = conflict;
	const p = next.pipeline;
	if (p !== undefined) {
		// Once someone starts a manual job, the next one it stops at is news.
		const last = lastOutcome(old, p.id);
		const ended = outcome(p) ?? (last === "manual" ? undefined : last);
		settled.pipeline = ended === undefined ? p : { ...p, lastOutcome: ended };
	}
	return settled;
}

/**
 * The comments in `next` that weren't there before. Only the newest are fetched, so deleting one can bring an older one
 * back into view; its time tells it from a new one.
 */
export function added(old: readonly Comment[], next: readonly Comment[]): Comment[] {
	const newest = Math.max(...old.map((c) => c.at), Number.NEGATIVE_INFINITY);
	return next.filter((c) => c.at >= newest && !old.some((o) => o.id === c.id));
}

/** The events worth waking an agent for between two looks. */
export function diff(old: MrState, next: MrState): Event[] {
	const events: Event[] = [];
	const p = next.pipeline;
	const ended = p === undefined ? undefined : outcome(p);
	if (p !== undefined && ended !== undefined && lastOutcome(old, p.id) !== ended) {
		events.push(
			ended === "failed"
				? { kind: "pipeline_failed", pipeline: p.id, jobs: p.failedJobs.map((job) => job.name) }
				: { kind: "pipeline_ended", pipeline: p.id, status: ended },
		);
	}
	const fresh = added(old.comments, next.comments);
	for (const c of fresh) {
		if (c.writer === "me" || c.writer === "other") events.push({ kind: "comment", author: c.author });
	}
	for (const c of fresh) {
		if (c.findings !== undefined) events.push({ kind: "review", author: c.author, comments: c.findings });
	}
	if (next.conflict === true && old.conflict !== true) events.push({ kind: "conflict" });
	for (const pr of next.issue?.linked ?? []) {
		if (pr.open && !old.issue?.linked.some((each) => each.url === pr.url))
			events.push({ kind: "linked", url: pr.url });
	}
	if (next.lifecycle !== old.lifecycle && next.lifecycle !== "open") {
		if (next.issue === undefined) events.push({ kind: next.lifecycle });
		else {
			const { how = "unstated", by } = next.issue;
			events.push({ kind: "issue_closed", how, ...(by === undefined ? {} : { by }) });
		}
	}
	return events;
}

/** Whether `event` still describes the MR, for sending it later. */
export function stillTrue(event: Event, state: MrState): boolean {
	const ended = (pipeline: string, how: PipelineStatus) =>
		state.pipeline?.id === pipeline && outcome(state.pipeline) === how;
	switch (event.kind) {
		case "pipeline_failed":
			return ended(event.pipeline, "failed");
		case "pipeline_ended":
			// The end of the MR overtakes a pass, and a conflict, but no failure.
			return (event.status !== "passed" || state.lifecycle === "open") && ended(event.pipeline, event.status);
		case "conflict":
			return state.lifecycle === "open" && state.conflict === true;
		default:
			return true;
	}
}

/** `state` without what comments say, for storing. */
export const stripped = (state: MrState): MrState => ({
	...state,
	comments: state.comments.map(({ body: _, url: __, said: ___, edited: ____, ...comment }) => comment),
});

/** The MR's state on one line. */
export function summary(state: MrState): string {
	const comments = state.comments.filter((c) => c.writer !== "agent").length;
	const counted = comments === 0 ? [] : [comments === 1 ? "1 comment" : `${comments} comments`];
	if (state.issue !== undefined) {
		const { how, linked } = state.issue;
		const prs = linked.length === 0 ? [] : [linked.length === 1 ? "1 linked PR" : `${linked.length} linked PRs`];
		return [state.lifecycle === "open" ? "open" : closedPhrase(how ?? "unstated"), ...prs, ...counted].join(", ");
	}
	const parts: string[] = [state.lifecycle];
	const p = state.pipeline;
	if (p !== undefined) {
		const how = outcome(p);
		parts.push(how === "manual" ? "pipeline waiting at a manual job" : `pipeline ${how ?? "running"}`);
	} else if (state.lifecycle === "open") parts.push("no pipeline");
	if (state.conflict === true) parts.push("conflict");
	if (state.approved) parts.push("approved");
	parts.push(...counted);
	if (state.openThreads > 0)
		parts.push(state.openThreads === 1 ? "1 open thread" : `${state.openThreads} open threads`);
	return parts.join(", ");
}

export const isPass = (event: Event) => event.kind === "pipeline_ended" && event.status === "passed";
