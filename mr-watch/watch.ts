// One session's watch of one MR: what was last seen, what waits to be told, and when to look and send. Ported from
// mosa (rex-orca), src/mrwatch/watcher.rs and schedule.rs. Times are milliseconds since the epoch.

import type { MrRef } from "../shared/forge/refs.ts";
import { type Commands, type Order, orderIn } from "./commands.ts";
import { added, diff, type Event, type MrState, NOTHING_SEEN, settle, stillTrue, stripped } from "./state.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

/** How long each wait is. */
export type Timing = {
	/** A session's news is sent once it has been quiet this long, */
	quiet: number;
	/** or this long after its first, */
	longest: number;
	/** and its agent has been idle this long. */
	idle: number;
	shortestWait: number;
	longestWait: number;
	/** How long a task waits between searches for a branch's MRs, at most. */
	longestSearch: number;
	/** How long an agent must have stopped before a comment's 👀 goes, */
	peek: number;
	/** and how long when it can't be asked. */
	gone: number;
	/** The wait between looks at an MR whose changes are pushed, */
	pushedWait: number;
	/** and how long after a push it is looked at: GitLab is still settling. */
	settle: number;
	/** The longest wait between looks at a quiet issue. */
	longestIssueWait: number;
	/** How long an ended MR an agent asked for is still listed. */
	keepEnded: number;
	/** How long a message is held for an archived session. */
	held: number;
};

export function timing(scale = 1): Timing {
	const real: Timing = {
		quiet: MINUTE,
		longest: 5 * MINUTE,
		idle: 10 * SECOND,
		shortestWait: MINUTE,
		longestWait: 15 * MINUTE,
		longestSearch: 5 * MINUTE,
		longestIssueWait: DAY,
		pushedWait: 5 * MINUTE,
		settle: 2 * SECOND,
		peek: 5 * SECOND,
		gone: 2 * MINUTE,
		keepEnded: DAY,
		held: 30 * DAY,
	};
	return Object.fromEntries(Object.entries(real).map(([key, value]) => [key, value * scale])) as Timing;
}

export type Watch = {
	session: string;
	/** The task's repository it was found in: its folder's name there; empty when an agent asked for it. */
	repo: string;
	/** The session only waits for it to merge or close: it isn't the owner. */
	untilMerged?: boolean;
	muted?: boolean;
	ref: MrRef;
	state: MrState;
	/** When the state last changed. */
	changedAt: number;
	/** When it was last read; 0: never. */
	lookedAt: number;
	nextAt: number;
	failures: number;
	/** Why it can't be read; empty while it can. */
	problem: string;
	pending: Event[];
	firstEventAt: number;
	lastEventAt: number;
	/** When the watch began: a command from before it doesn't count. */
	since?: number;
	/** Commands read and not yet given to the session. */
	orders?: Order[];
	/** How many messages were composed. */
	sent: number;
	/** Since when its news has waited for an archived session; 0: it doesn't. */
	heldSince: number;
};

export function newWatch(session: string, repo: string, ref: MrRef, now: number): Watch {
	return {
		session,
		repo,
		ref,
		state: NOTHING_SEEN,
		changedAt: now,
		lookedAt: 0,
		nextAt: now,
		failures: 0,
		problem: "",
		pending: [],
		firstEventAt: 0,
		lastEventAt: 0,
		since: now,
		sent: 0,
		heldSince: 0,
	};
}

/** Whether the MR is over: it isn't looked at again. */
export const ended = (watch: Watch) => watch.state.lifecycle !== "open";

/** Seconds until the next look: longer the longer nothing happened, but never while a pipeline runs. */
export function nextWait(watch: Watch, now: number, t: Timing, random = Math.random, commands = false): number {
	// GitHub doesn't push an issue's changes: ask less and less often, and not all at once.
	if (watch.state.issue !== undefined && watch.pending.length === 0) {
		const wait = Math.min(t.longestIssueWait, Math.max(t.shortestWait, (now - watch.changedAt) / 20));
		return wait * (0.8 + 0.4 * random());
	}
	const p = watch.state.pipeline;
	// With commands on, the person waits for theirs to be read.
	if (watch.pending.length > 0 || p?.status === "running" || (commands && !watch.untilMerged)) return t.shortestWait;
	return Math.min(t.longestWait, Math.max(t.shortestWait, (now - watch.changedAt) / 20));
}

/** `watch` after a look that read `read`. */
export function saw(watch: Watch, read: MrState, now: number, t: Timing, commands?: Commands): Watch {
	const settled = settle(watch.state, read);
	const state = stripped(settled);
	// Only an MR's owner takes commands, muted or not.
	const taking = commands?.on === true && !watch.untilMerged && state.issue === undefined;
	const since = Math.max(watch.since ?? 0, commands?.since ?? 0);
	const orders = taking
		? added(watch.state.comments, settled.comments).flatMap((comment): Order[] => {
				const text = comment.at >= since ? orderIn(comment, commands.prefix) : undefined;
				const url = comment.url ?? watch.ref.url;
				return text === undefined ? [] : [{ id: comment.id, url, text, at: now, retryAt: 0 }];
			})
		: [];
	// A command is no news besides.
	const told = { ...state, comments: state.comments.filter((c) => !orders.some((order) => order.id === c.id)) };
	const all = diff(watch.state, told);
	const events = watch.muted
		? []
		: watch.untilMerged
			? all.filter((e) => e.kind === "merged" || e.kind === "closed")
			: all;
	const changed = JSON.stringify(state) !== JSON.stringify(watch.state);
	const next: Watch = {
		...watch,
		state,
		changedAt: changed ? now : watch.changedAt,
		lookedAt: now,
		failures: 0,
		problem: "",
		...(orders.length === 0 ? {} : { orders: [...(watch.orders ?? []), ...orders] }),
		pending: [...watch.pending, ...events],
		firstEventAt: watch.pending.length > 0 ? watch.firstEventAt : events.length > 0 ? now : 0,
		lastEventAt: events.length > 0 ? now : watch.lastEventAt,
	};
	return { ...next, nextAt: now + nextWait(next, now, t, Math.random, commands?.on === true) };
}

/** `watch` after a look that failed for `why`. */
export function failed(watch: Watch, why: string, now: number, t: Timing): Watch {
	const failures = watch.failures + 1;
	const next = { ...watch, failures, problem: failures >= 5 ? why : watch.problem };
	// An issue that can't be read may be gone for good.
	const gone = watch.state.issue !== undefined && failures >= 5;
	return { ...next, nextAt: now + (gone ? nextWait(next, now, t) : t.shortestWait) };
}

/** Whether the news of a session's watches has waited long enough to send, together. */
export function waited(watches: readonly Watch[], now: number, t: Timing): boolean {
	const news = watches.filter((watch) => watch.pending.length > 0);
	return (
		news.length > 0 &&
		(now - Math.max(...news.map((watch) => watch.lastEventAt)) >= t.quiet ||
			now - Math.min(...news.map((watch) => watch.firstEventAt)) >= t.longest)
	);
}

/** What of the news is still true, to send; the watch loses its news either way. */
export function take(watch: Watch): { events: Event[]; watch: Watch } {
	return {
		events: watch.pending.filter((event) => stillTrue(event, watch.state)),
		watch: { ...watch, pending: [], firstEventAt: 0, lastEventAt: 0, heldSince: 0 },
	};
}
