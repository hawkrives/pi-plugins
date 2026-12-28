// Who watches what. Each MR has one owner, which hears all of its news; any number of sessions can wait for it to end.
// Ported from mosa (rex-orca), src/mrwatch/commands.rs and store.rs.

import type { Memory, Repo } from "./memory.ts";
import { label } from "./message.ts";
import type { MrRef } from "./refs.ts";
import { type MrState, stripped, summary } from "./state.ts";
import { newWatch, nextWait, type Timing, type Watch } from "./watch.ts";

/** A refusal whose words the agent reads. */
export class Refusal extends Error {}

export type Ask = {
	session: string;
	/** Only to hear that it merged or closed; the owner stays the same. */
	untilMerged: boolean;
	/** To take it over from another session. */
	take: boolean;
};

const same = (watch: Watch, url: string) => watch.ref.url.toLowerCase() === url.toLowerCase();

const repoOf = (memory: Memory, watch: Watch): Repo | undefined =>
	memory.tasks.find((task) => task.session === watch.session)?.repos.find((repo) => repo.name === watch.repo);

/** Drops `watch`; the search for the task's branch must not bring it back. */
export function drop(memory: Memory, watch: Watch): void {
	const repo = repoOf(memory, watch);
	if (repo !== undefined) repo.dropped = [...(repo.dropped ?? []), watch.ref.url];
	memory.watches.splice(memory.watches.indexOf(watch), 1);
}

const owns = (watch: Watch) => !watch.untilMerged && watch.state.issue === undefined;

/** The session that owns `url`, when another than `session` does. */
export const otherOwner = (memory: Memory, url: string, session: string) =>
	memory.watches.find((watch) => same(watch, url) && owns(watch) && watch.session !== session);

/**
 * Has a session watch an MR whose state is `state` now: what is already true then brings no message. `gone` says
 * whether a session is archived or deleted, so that its MR can change hands. Answers what to tell the agent.
 */
export function watchFor(
	memory: Memory,
	ref: MrRef,
	state: MrState,
	{ session, untilMerged, take }: Ask,
	gone: (session: string) => boolean,
	nameOf: (session: string) => string,
	now: number,
	t: Timing,
): string {
	const issue = state.issue !== undefined;
	if (issue && (untilMerged || take))
		throw new Refusal("`untilMerged` and `take` are for MRs: an issue has no owner.");
	if (untilMerged && take) throw new Refusal("Wait for the MR to end or take it over, not both.");
	const line = `${label(ref)}: ${summary(state)}`;
	if (state.lifecycle !== "open") return `${line}. Not watching it: it ${issue ? "is closed" : "has ended"}.`;
	const mine = memory.watches.find((watch) => same(watch, ref.url) && watch.session === session);
	if (untilMerged && mine !== undefined && !mine.untilMerged) {
		return `${line}. This session owns it, so it already hears when it merges or closes.`;
	}
	let lost: Watch | undefined;
	if (!untilMerged && !issue) {
		lost = otherOwner(memory, ref.url, session);
		if (lost !== undefined && !take && !gone(lost.session)) {
			throw new Refusal(
				`${label(ref)} belongs to ${nameOf(lost.session)}. To hear only when it merges or closes, set ` +
					"`untilMerged`. To take it over, set `take`.",
			);
		}
		if (lost !== undefined) drop(memory, lost);
	}
	const fresh: Watch = {
		...newWatch(session, mine?.repo ?? "", ref, now),
		untilMerged,
		state: stripped(state),
		lookedAt: now,
		sent: mine?.sent ?? 0,
		// What still waits for the owner goes to whoever owns it next.
		...(untilMerged ? {} : { orders: mine?.orders ?? lost?.orders ?? [] }),
	};
	const watch = { ...fresh, nextAt: now + nextWait(fresh, now, t) };
	if (mine === undefined) memory.watches.push(watch);
	else memory.watches[memory.watches.indexOf(mine)] = watch;
	for (const repo of memory.tasks.find((task) => task.session === session)?.repos ?? []) {
		if (repo.dropped !== undefined) repo.dropped = repo.dropped.filter((url) => url !== ref.url);
	}
	const text = issue
		? `Watching ${line}. This session will hear of new comments and linked PRs, and when it closes.`
		: untilMerged
			? `Watching ${line}. This session will hear when it merges or closes.`
			: `Watching ${line}. Later changes go to this session.`;
	const taken = lost === undefined ? "" : `\nIt belonged to ${nameOf(lost.session)}, which hears no more about it.`;
	const none =
		state.pipeline === undefined && !untilMerged && !issue
			? "\nNo pipeline or check has started for its latest commit. If none starts, there is no result to send, so " +
				"don't wait for one without checking that this project runs any."
			: "";
	return `${text}${taken}${none}`;
}

/**
 * The watch a command changes: the calling session's if it watches the MR, else the owner's. So one that only waits for
 * an MR can't stop its owner's messages by accident.
 */
export function chosen(memory: Memory, url: string, session: string): Watch {
	const all = memory.watches.filter((watch) => same(watch, url));
	// An issue's watches are each their session's own.
	const found = all.find((watch) => watch.session === session) ?? all.find(owns);
	if (found !== undefined) return found;
	if (all.length === 0) throw new Refusal(`${url} isn't watched.`);
	if (all[0]!.state.issue !== undefined) throw new Refusal(`This session doesn't watch ${url}.`);
	throw new Refusal(`${url} has no owner, only sessions that wait for it to end, and this one isn't among them.`);
}

/** Muting drops what was waiting to be sent; what happens while muted is never told. */
export function mute(memory: Memory, watch: Watch, muted: boolean): void {
	const { outbox: _, ...rest } = watch;
	memory.watches[memory.watches.indexOf(watch)] = {
		...(muted ? rest : watch),
		muted,
		pending: [],
		firstEventAt: 0,
		lastEventAt: 0,
		heldSince: 0,
	};
}

/** Every watched MR, each once, with the sessions that watch it. */
export function describe(memory: Memory, nameOf: (session: string) => string): string {
	const byUrl = new Map<string, Watch[]>();
	for (const watch of memory.watches) byUrl.set(watch.ref.url, [...(byUrl.get(watch.ref.url) ?? []), watch]);
	return [...byUrl.values()]
		.map((watches) => {
			const all = [...watches].sort((a, b) => Number(a.untilMerged ?? false) - Number(b.untilMerged ?? false));
			const first = all[0]!;
			const lines = [`${label(first.ref)}: ${first.lookedAt === 0 ? "not read yet" : summary(first.state)}`];
			lines.push(`  ${first.ref.url}`);
			const problem = all.find((watch) => watch.problem !== "")?.problem;
			if (problem !== undefined) lines.push(`  can't be read: ${problem}`);
			const issue = first.state.issue !== undefined;
			if (first.untilMerged) lines.push("  no owner");
			for (const watch of all) {
				const role = issue ? "watched by " : watch.untilMerged ? "waits for it to end: " : "owner: ";
				const notes = [watch.muted ? "muted" : "", watch.heldSince > 0 ? "news held, the session is archived" : ""];
				const said = notes.filter((note) => note !== "").join(", ");
				lines.push(`  ${role}${nameOf(watch.session)}${said === "" ? "" : ` (${said})`}`);
				for (const order of watch.orders ?? []) {
					lines.push(`    a command waits: ${JSON.stringify(order.text.split("\n")[0]!.slice(0, 80))}`);
				}
			}
			return lines.join("\n");
		})
		.join("\n");
}
