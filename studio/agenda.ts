// What stands where at Home: the sessions, the documents and boards, and what other plugins have (`home-rows.ts`), as one
// list in four groups. Values in, values out.
import type { Mood } from "./creature.tsx";
import type { HomeRow } from "./home-rows.ts";

export type Group = "needs" | "now" | "next" | "last";
export const GROUPS: readonly Group[] = ["needs", "now", "next", "last"];

/** A session, as Home knows it. */
export type Sat = { readonly id: string; readonly name: string; readonly mood: Mood; readonly at: number };
/** A document, a board: `kind` says which. */
export type Made = { readonly id: string; readonly kind: string; readonly name: string; readonly at: number };
/** Another plugin's row, and whose it is. */
export type Given = { readonly source: string; readonly row: HomeRow };

export type Entry = {
	readonly key: string;
	/** What it is one of: a session, a kind of thing, a source's. */
	readonly kind: string;
	readonly group: Group;
	readonly at: number;
	readonly name: string;
	readonly line: string | undefined;
	/** It has a question for the person. */
	readonly waits: boolean;
	/** The session to say what it is at, where nothing else does. */
	readonly says: string | undefined;
	readonly of:
		| { readonly is: "session"; readonly session: Sat }
		| { readonly is: "thing"; readonly thing: Made }
		| { readonly is: "given"; readonly row: HomeRow };
};

export const SESSION = "session";
const GROUP_OF: Readonly<Record<Mood, Group>> = { wants: "needs", failed: "needs", working: "now", asleep: "last" };

/** `asking`: what sessions ask the person, by their ids. */
export function agenda({
	sessions,
	asking,
	things,
	given,
}: {
	readonly sessions: readonly Sat[];
	readonly asking: ReadonlyMap<string, string>;
	readonly things: readonly Made[];
	readonly given: readonly Given[];
}): Readonly<Record<Group, readonly Entry[]>> {
	const entries: Entry[] = [
		...given.map(
			({ source, row }): Entry => ({
				key: `${source}/${row.id}`,
				kind: source,
				group: row.when,
				at: row.at,
				name: row.name,
				line: row.line,
				waits: false,
				says: undefined,
				of: { is: "given", row },
			}),
		),
		...sessions.map((session) => ofSession(session, asking)),
		...things.map(
			(thing): Entry => ({
				key: thing.id,
				kind: thing.kind,
				group: "last",
				at: thing.at,
				name: thing.name,
				line: undefined,
				waits: false,
				says: undefined,
				of: { is: "thing", thing },
			}),
		),
	];
	// One nobody ever touched is nothing to go on with.
	const of = (group: Group) =>
		entries.filter((entry) => entry.group === group && entry.at > 0).sort((a, b) => b.at - a.at);
	return { needs: of("needs"), now: of("now"), next: of("next").reverse(), last: of("last") };
}

function ofSession(session: Sat, asking: ReadonlyMap<string, string>): Entry {
	const question = asking.get(session.id);
	const group = question === undefined ? GROUP_OF[session.mood] : "needs";
	return {
		key: session.id,
		kind: SESSION,
		group,
		at: session.at,
		name: session.name,
		line: question,
		waits: question !== undefined,
		says: question === undefined && group !== "last" ? session.id : undefined,
		of: { is: "session", session },
	};
}

/**
 * The first `few` of `entries`, with at most `same` of one kind while there are others, so that a day of sessions leaves
 * room for the document of this morning. In their order.
 */
export function fewOf(entries: readonly Entry[], few: number, same: number): readonly Entry[] {
	const count = new Map<string, number>();
	const mixed = entries.filter(({ kind }) => {
		const now = (count.get(kind) ?? 0) + 1;
		count.set(kind, now);
		return now <= same;
	});
	const kept = new Set(mixed.slice(0, few));
	for (const entry of entries) if (kept.size < few) kept.add(entry);
	return entries.filter((entry) => kept.has(entry));
}
