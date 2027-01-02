// The plans handed over, their rounds' texts, and the notes that aren't sent. It checks no caller: `server.ts` does.

import {
	and,
	arr,
	eq,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	type RowOf,
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { messages, NOTES_MAX, Note, Plan, Submitted, Verdict } from "./contract.ts";
import { diff, linesOf, moved } from "./lines.ts";
import { planReviewPlugin } from "./plugin.ts";

/** A refusal whose words people and agents read. */
export function refused(words: string) {
	return invalid("args", `plan-review: ${words}`, { message: messages.message("failed", words) });
}

/** One row per plan: a document its session's agent handed over. */
const planColumns = {
	session: str(),
	plan: str(),
	name: str(),
	round: int(),
	at: int(),
	since: int(),
	verdict: str(),
	by: str(),
};
const Plans = planReviewPlugin.table("plans", {
	version: 1,
	columns: planColumns,
	key: ["session", "plan"],
	indexes: { by_time: ["session", "at"] },
});

/** Every text handed over. */
const Rounds = planReviewPlugin.table("rounds", {
	version: 1,
	columns: { session: str(), plan: str(), round: int(), text: str() },
	key: ["session", "plan", "round"],
});

const noteColumns = {
	session: str(),
	note: str(),
	person: str(),
	plan: str(),
	round: int(),
	start: int(),
	end: int(),
	quote: str(),
	words: str(),
	text: str(),
	at: int(),
};
const Notes = planReviewPlugin.table("notes", {
	version: 1,
	columns: noteColumns,
	key: ["session", "note"],
	indexes: { by_person: ["session", "person", "at"] },
});

const planOf = ({ session: _session, ...row }: RowOf<typeof planColumns>) => row as Plan;
const noteOf = ({ session: _session, person: _person, at: _at, ...row }: RowOf<typeof noteColumns>) => row as Note;

const Whose = { session: str(), person: str() };
const Where = { session: str(), plan: str() };

export const PlanStore = planReviewPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		plans: queries(Plan, { of: obj({ session: str() }) }),
		notes: queries(Note, { of: obj(Whose) }),
		/** Keeps `text` as the plan's next round, and moves the notes whose lines are still there. */
		submit: method(obj({ ...Where, name: str(), text: str() }), Submitted),
		text: method(obj({ ...Where, round: int() }), str()),
		/** A plan and a person's notes on it. */
		read: method(obj({ ...Where, person: str() }), obj({ plan: Plan, notes: arr(Note) })),
		add: method(obj({ ...Where, person: str(), round: int(), start: int(), end: int(), words: str(), text: str() })),
		edit: method(obj({ ...Whose, note: str(), text: str() })),
		remove: method(obj({ ...Whose, note: str() })),
		/** Keeps the verdict on `round`, and takes away the notes that went with it. */
		settle: method(obj({ ...Where, round: int(), verdict: Verdict, by: str(), notes: arr(str()) })),
		clear: method(obj({ session: str() })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PlanStore, (_params, self) => {
		const plans = self.table(Plans);
		const rounds = self.table(Rounds);
		const notes = self.table(Notes);
		const planRow = async (tx: Tx, session: string, plan: string) => {
			const row = await tx.get(plans, { session, plan });
			if (row === undefined) throw refused("This plan isn't here any more.");
			return row;
		};
		const textOf = async (tx: Tx, session: string, plan: string, round: number) => {
			const row = await tx.get(rounds, { session, plan, round });
			if (row === undefined) throw refused("This version of the plan isn't here any more.");
			return row.text;
		};
		const ownNote = async (tx: Tx, { session, person, note }: { session: string; person: string; note: string }) => {
			const row = await tx.get(notes, { session, note });
			if (row === undefined || row.person !== person) throw refused("This comment isn't here any more.");
			return row;
		};
		const notesOn = async (tx: Tx, session: string, plan: string) => {
			const found = [];
			for await (const row of tx.rows(
				notes,
				query(Notes).where((c) => eq(c.session, session)),
			)) {
				if (row.plan === plan) found.push(row);
			}
			return found.sort((a, b) => a.at - b.at);
		};
		return {
			plans: self.queries(
				plans,
				{ map: planOf },
				{
					of: ({ session }) =>
						query(Plans)
							.where((c) => eq(c.session, session))
							.orderBy((c) => c.at, "desc"),
				},
			),
			notes: self.queries(
				notes,
				{ map: noteOf },
				{
					of: ({ session, person }) =>
						query(Notes)
							.where((c) => and(eq(c.session, session), eq(c.person, person)))
							.orderBy((c) => c.at, "asc"),
				},
			),
			submit: ({ session, plan, name, text }, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(plans, { session, plan });
					const before = now === undefined ? "" : await textOf(tx, session, plan, now.round);
					// Handed over twice before anyone answered: there is nothing new to read.
					if (now?.verdict === "" && before === text) {
						tx.update(plans, { session, plan }, { name });
						return { plan: plan as Plan["plan"], name, round: now.round };
					}
					const round = (now?.round ?? 0) + 1;
					const since = now === undefined ? 0 : now.verdict === "" ? now.since : now.round;
					tx.put(rounds, { session, plan, round, text });
					tx.put(plans, { session, plan, name, round, at: Date.now(), since, verdict: "", by: "" });
					const ops = diff(before, text);
					for (const { note, round: of, start, end } of await notesOn(tx, session, plan)) {
						const there = of === now?.round ? moved(ops, start, end) : undefined;
						if (there === undefined) continue;
						tx.update(notes, { session, note }, { round, ...there, quote: linesOf(text, there) });
					}
					return { plan: plan as Plan["plan"], name, round };
				}, ctx),
			text: ({ session, plan, round }, ctx) => self.tx((tx) => textOf(tx, session, plan, round), ctx),
			read: ({ session, plan, person }, ctx) =>
				self.tx(async (tx) => {
					const row = planOf(await planRow(tx, session, plan));
					const own = (await notesOn(tx, session, plan)).filter((note) => note.person === person);
					return { plan: row, notes: own.map(noteOf) };
				}, ctx),
			add: ({ session, person, plan, round, start, end, words, text }, ctx) =>
				self.tx(async (tx) => {
					const now = await planRow(tx, session, plan);
					if (now.verdict !== "") throw refused("This version has its verdict already.");
					const own = (await notesOn(tx, session, plan)).filter((note) => note.person === person);
					if (own.length >= NOTES_MAX) throw refused(`A review has at most ${NOTES_MAX} comments.`);
					const source = await textOf(tx, session, plan, round);
					if (end < start || end > source.split("\n").length) throw refused("The plan has no such lines.");
					const latest = round === now.round ? undefined : await textOf(tx, session, plan, now.round);
					const there = latest === undefined ? undefined : moved(diff(source, latest), start, end);
					const on = there ?? { start, end };
					tx.put(notes, {
						...{ session, note: uuidv7(), person, plan, words, text, at: Date.now() },
						...{ round: there === undefined ? round : now.round, ...on },
						quote: linesOf(there === undefined ? source : latest!, on),
					});
					return null;
				}, ctx),
			edit: ({ text, ...which }, ctx) =>
				self.tx(async (tx) => {
					const { session, note } = await ownNote(tx, which);
					tx.update(notes, { session, note }, { text });
					return null;
				}, ctx),
			remove: ({ session, person, note }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(notes, { session, note });
					if (row?.person === person) tx.delete(notes, { session, note });
					return null;
				}, ctx),
			settle: ({ session, plan, round, verdict, by, notes: sent }, ctx) =>
				self.tx(async (tx) => {
					// The agent may have handed over the next round already.
					if ((await planRow(tx, session, plan)).round === round) {
						tx.update(plans, { session, plan }, { verdict, by });
					}
					for (const note of sent) tx.delete(notes, { session, note });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(plans, (c) => eq(c.session, session));
					tx.deleteWhere(rounds, (c) => eq(c.session, session));
					tx.deleteWhere(notes, (c) => eq(c.session, session));
					return null;
				}, ctx),
		};
	});
}
