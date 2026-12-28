// One session's watch of one MR: what was last seen, what waits to be told, and when to look and send. Ported from
// mosa (rex-orca), src/mrwatch/watcher.rs and schedule.rs. Times are milliseconds since the epoch.

import type { MrRef } from "./refs.ts";
import { diff, type Event, type MrState, NOTHING_SEEN, settle, stillTrue, stripped } from "./state.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

/** How long each wait is. */
export type Timing = {
	/** An MR with news is sent once it has been quiet this long, */
	quiet: number;
	/** or this long after its first news. */
	longest: number;
	/** A message is composed only from a look this fresh. */
	fresh: number;
	shortestWait: number;
	longestWait: number;
	/** How long a task waits between searches for a branch's MRs, at most. */
	longestSearch: number;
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
		fresh: 30 * SECOND,
		shortestWait: MINUTE,
		longestWait: 15 * MINUTE,
		longestSearch: 5 * MINUTE,
		longestIssueWait: DAY,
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
	/** A message composed and not yet known to have arrived. Its id lets the session take it once. */
	outbox?: { id: string; text: string; retryAt: number };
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
		sent: 0,
		heldSince: 0,
	};
}

/** Whether the MR is over: it isn't looked at again. */
export const ended = (watch: Watch) => watch.state.lifecycle !== "open";

/** Seconds until the next look: longer the longer nothing happened, but never while a pipeline runs. */
export function nextWait(watch: Watch, now: number, t: Timing, random = Math.random): number {
	// GitHub doesn't push an issue's changes: ask less and less often, and not all at once.
	if (watch.state.issue !== undefined && watch.pending.length === 0) {
		const wait = Math.min(t.longestIssueWait, Math.max(t.shortestWait, (now - watch.changedAt) / 20));
		return wait * (0.8 + 0.4 * random());
	}
	const p = watch.state.pipeline;
	if (watch.pending.length > 0 || p?.status === "running") return t.shortestWait;
	return Math.min(t.longestWait, Math.max(t.shortestWait, (now - watch.changedAt) / 20));
}

/** `watch` after a look that read `read`. */
export function saw(watch: Watch, read: MrState, now: number, t: Timing): Watch {
	const state = stripped(settle(watch.state, read));
	const all = diff(watch.state, state);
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
		pending: [...watch.pending, ...events],
		firstEventAt: watch.pending.length > 0 ? watch.firstEventAt : events.length > 0 ? now : 0,
		lastEventAt: events.length > 0 ? now : watch.lastEventAt,
	};
	return { ...next, nextAt: now + nextWait(next, now, t) };
}

/** `watch` after a look that failed for `why`. */
export function failed(watch: Watch, why: string, now: number, t: Timing): Watch {
	const failures = watch.failures + 1;
	const next = { ...watch, failures, problem: failures >= 5 ? why : watch.problem };
	// An issue that can't be read may be gone for good.
	const gone = watch.state.issue !== undefined && failures >= 5;
	return { ...next, nextAt: now + (gone ? nextWait(next, now, t) : t.shortestWait) };
}

/** Whether `watch`'s news has waited long enough to send. */
export function waited(watch: Watch, now: number, t: Timing): boolean {
	return watch.pending.length > 0 && (now - watch.lastEventAt >= t.quiet || now - watch.firstEventAt >= t.longest);
}

/** What of the news is still true, to send; the watch loses its news either way. */
export function take(watch: Watch): { events: Event[]; watch: Watch } {
	return {
		events: watch.pending.filter((event) => stillTrue(event, watch.state)),
		watch: { ...watch, pending: [], firstEventAt: 0, lastEventAt: 0, heldSince: 0 },
	};
}
