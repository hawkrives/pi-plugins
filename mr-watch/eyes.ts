// The 👀 reactions: on a command's comment until the agent stops working on it, and on each MR of the person's where a
// command reaches an agent. Ported from mosa (rex-orca), src/mrwatch/watcher.rs.

import type { MrRef } from "../shared/forge/refs.ts";
import type { Eyes } from "./forge.ts";
import type { Memory } from "./memory.ts";
import { ended, type Timing, type Watch } from "./watch.ts";

export type Mark = {
	/** A command's comment, or the MR itself. */
	on: "comment" | "mr";
	ref: MrRef;
	/** The session working on the comment; empty on an MR. */
	session: string;
	/** Its id on the forge; empty for an MR whose 👀 aren't ours to touch. */
	id: string;
	added: boolean;
	/** The reaction is to come off. */
	done: boolean;
	/** Since when the session has not been working; 0: it is. */
	idleSince: number;
	failures: number;
	retryAt: number;
};

/** How many times taking one off is tried: about a month. */
const UNMARKS_TRIED = 30 * 24;

export const commentMark = (watch: Watch, id: string): Mark => ({
	on: "comment",
	ref: watch.ref,
	session: watch.session,
	id,
	added: false,
	done: false,
	idleSince: 0,
	failures: 0,
	retryAt: 0,
});

export type Sessions = {
	/** Whether the session's agent works now; `undefined` when it can't be asked, as when it is archived. */
	working(session: string): Promise<boolean | undefined>;
};

export type Reactions = {
	eyes(ref: MrRef): Promise<Eyes>;
	react(ref: MrRef, id: string, on: boolean): Promise<void>;
};

/** Finds the comments whose agent has stopped working: just now, or for long when it can't be asked. */
async function seeStopped(marks: Mark[], sessions: Sessions, now: number, t: Timing): Promise<void> {
	const asked = new Map<string, boolean | undefined>();
	for (const mark of marks) {
		if (mark.on !== "comment" || mark.done) continue;
		if (!asked.has(mark.session)) asked.set(mark.session, await sessions.working(mark.session));
		const working = asked.get(mark.session);
		if (working === true) {
			mark.idleSince = 0;
			continue;
		}
		mark.idleSince ||= now;
		mark.done = now - mark.idleSince >= (working === undefined ? t.gone : t.peek);
	}
}

/**
 * Puts 👀 where it belongs and takes it off elsewhere, changing `memory.marks`. `commands` says whether commands are on:
 * without them, no MR keeps one.
 */
export async function showEyes(
	memory: Memory,
	commands: boolean,
	sessions: Sessions,
	forge: Reactions,
	now: number,
	t: Timing,
	report: (error: unknown) => void,
): Promise<void> {
	const marks = memory.marks ?? [];
	await seeStopped(marks, sessions, now, t);
	const owned = new Map(
		(commands ? memory.watches : [])
			.filter((watch) => !watch.untilMerged && watch.state.issue === undefined && !ended(watch))
			.filter((watch) => watch.lookedAt > 0)
			.map((watch) => [watch.ref.url, watch.ref]),
	);
	for (const [url, ref] of owned) {
		if (marks.some((mark) => mark.on === "mr" && mark.ref.url === url)) continue;
		marks.push({
			on: "mr",
			ref,
			session: "",
			id: "",
			added: false,
			done: false,
			idleSince: 0,
			failures: 0,
			retryAt: 0,
		});
	}
	for (const mark of marks) {
		if (mark.on === "mr") mark.done = !owned.has(mark.ref.url);
	}
	const gone = new Set<Mark>();
	// Comments first: the person waits to see that theirs arrived.
	for (const mark of [...marks].sort((a, b) => Number(a.on === "mr") - Number(b.on === "mr"))) {
		if (mark.done && !mark.added) {
			gone.add(mark);
			continue;
		}
		if (mark.added !== mark.done || mark.retryAt > now) continue;
		try {
			if (mark.on === "mr" && !mark.done) {
				if (mark.id !== "" || mark.failures < 0) continue;
				const eyes = await forge.eyes(mark.ref);
				// GitLab clears the person's to-do for an MR they react to, which on another's may be a review they owe.
				// And 👀 that the person put there isn't ours to take off.
				if (!eyes.mine || eyes.on) {
					mark.failures = -1;
					continue;
				}
				mark.id = eyes.id;
			}
			await forge.react(mark.ref, mark.id, !mark.done);
			mark.failures = 0;
			if (mark.done) gone.add(mark);
			else mark.added = true;
		} catch (error) {
			report(error);
			mark.failures += 1;
			const longest = mark.on === "comment" ? 5 * t.shortestWait : 60 * t.shortestWait;
			mark.retryAt = now + Math.min(longest, t.shortestWait * 2 ** Math.min(mark.failures - 1, 10));
			if (mark.done && mark.failures >= UNMARKS_TRIED) gone.add(mark);
		}
	}
	memory.marks = marks.filter((mark) => !gone.has(mark));
}
