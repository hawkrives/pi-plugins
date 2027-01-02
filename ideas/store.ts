// The ideas themselves: one row each. Every change checks and writes in one commit, so two can't take one title or
// pass a session's limit.

import {
	arr,
	bool,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
	opt,
	or,
	type PiRoamPrincipal,
	queries,
	query,
	type RowOf,
	type Static,
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { AskedIdea, Question, ROUNDS, Suggested, Taken } from "./contract.server.ts";
import {
	AskedOf,
	Conflict,
	Content,
	EndedAs,
	Evidence,
	Idea,
	IdeaId,
	messages,
	OPEN_PER_SESSION,
	Suggestion,
} from "./contract.ts";
import { problem, revealed, titleKey, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";
import { Side, Words } from "./shared.ts";
import {
	type Access,
	Answered,
	Asked,
	answer,
	ask,
	lend,
	Synced,
	type SyncedRow,
	settle,
	sharedNow,
	Terms,
	Told,
	take,
} from "./synced.ts";

/** A refusal whose words people and agents read. */
export function refused(words: string) {
	const text = words.slice(0, 1000);
	return invalid("args", `ideas: ${text}`, { message: messages.message("failed", text) });
}

const columns = {
	idea: str(),
	title: str(),
	/** `titleKey(title)`. */
	key: str(),
	sources: json(arr(str()), { version: 1 }),
	text: str(),
	session: str(),
	by: str(),
	createdAt: int(),
	revision: int(),
	state: str(),
	endedAt: int(),
	task: str(),
};

export const RowsV1 = ideasPlugin.table("ideas", { version: 1, columns, key: ["idea"] });

/**
 * Version 2: whether a person has edited the idea. Version 1 didn't keep it, and a drop or restore raised the revision
 * too, so every changed idea counts as edited.
 */
export const RowsV2 = evolveTable(RowsV1, (t) =>
	t.add("edited", bool({ default: false })).rows((row) => ({ edited: row.revision > 1 })),
);

/** Version 3: what an idea was merged into, and whether a model wrote its text anew. */
const RowsV3 = evolveTable(RowsV2, (t) =>
	t.add("into", str({ default: "" })).add("rewritten", bool({ default: false })),
);

/** Version 4: the session that claimed the idea, and its name then. */
export const RowsV4 = evolveTable(RowsV3, (t) =>
	t.add("claim", str({ default: "" })).add("claimedBy", str({ default: "" })),
);

/**
 * Version 5: whether the session that recorded it, its task's and the one that claimed it are on the other machine, and
 * whether a person said that it goes there although it is for no repository.
 */
const Rows = evolveTable(RowsV4, (t) =>
	t
		.add("away", bool({ default: false }))
		.add("taskAway", bool({ default: false }))
		.add("claimAway", bool({ default: false }))
		.add("ticked", bool({ default: false })),
);

export type Row = RowOf<typeof columns> & {
	readonly edited: boolean;
	readonly into: string;
	readonly rewritten: boolean;
	readonly claim: string;
	readonly claimedBy: string;
	readonly away: boolean;
	readonly taskAway: boolean;
	readonly claimAway: boolean;
	readonly ticked: boolean;
};

/** What waits for a person, and what they turned down. Both go when one of their ideas changes. */
const Suggestions = ideasPlugin.table("suggestions", {
	version: 1,
	columns: {
		suggestion: str(),
		kind: str(),
		ideas: json(arr(str()), { version: 1 }),
		keep: str(),
		title: str(),
		text: str(),
		why: str(),
		evidence: json(arr(Evidence), { version: 1 }),
		mark: str(),
		/** `waiting`, or `declined`. */
		state: str(),
		at: int(),
	},
	key: ["suggestion"],
});

/** What was asked about an idea since it last changed. It goes when the idea changes, unless its answers did that. */
const Questions = ideasPlugin.table("questions", {
	version: 1,
	columns: {
		idea: str(),
		round: int(),
		/** The rounds before this one, answered. */
		earlier: json(arr(Question), { version: 1 }),
		questions: json(arr(Question), { version: 1 }),
		/** `AskedIdea`'s. */
		state: str(),
		at: int(),
	},
	key: ["idea"],
});

export const IdeasStore = ideasPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		rows: queries(Idea, { open: obj({}), ended: obj({}) }),
		suggestions: queries(Suggestion, { waiting: obj({}) }),
		questions: queries(AskedOf, { waiting: obj({}) }),
		asked: method(obj({}), arr(AskedIdea)),
		ask: method(
			obj({ idea: IdeaId, revision: int(), questions: arr(obj({ question: str(), options: arr(str()) })) }),
			Taken,
		),
		answer: method(obj({ idea: IdeaId, answers: arr(str()) })),
		leaveRough: method(obj({ idea: IdeaId })),
		/** The open and dropped ideas. */
		known: method(obj({}), arr(Idea)),
		read: method(obj({ idea: IdeaId }), arr(Idea)),
		/** Whether a person has edited the idea. */
		edited: method(obj({ idea: IdeaId }), bool()),
		add: method(obj({ draft: Content, session: str(), by: str() }), obj({ idea: IdeaId })),
		edit: method(obj({ idea: IdeaId, revision: int(), draft: Content })),
		/**
		 * A session's agent's edit. `asks`: a person has to allow it, and without `allowed` it is refused. `dry`: checks
		 * and answers only.
		 */
		revise: method(
			obj({
				idea: IdeaId,
				revision: int(),
				title: opt(str()),
				text: opt(str()),
				sources: opt(arr(str())),
				session: str(),
				allowed: bool(),
				dry: bool(),
			}),
			obj({ asks: bool(), before: Content, after: Content }),
		),
		/** Ends an open idea; as done, a dropped one too. Any other stays as it is. */
		end: method(obj({ idea: IdeaId, as: EndedAs })),
		restore: method(obj({ idea: IdeaId })),
		/** Claims an open idea for `session`, named `name`; refused while another session has it. */
		claim: method(obj({ idea: IdeaId, session: str(), name: str() })),
		/** Ends the claim on an idea; `session`: only its own, and `""`: any. */
		unclaim: method(obj({ idea: IdeaId, session: str() })),
		/** This machine's sessions that claim an open idea. */
		claimants: method(obj({}), arr(str())),
		/** Ends every claim of `sessions`. */
		lapse: method(obj({ sessions: arr(str()) })),
		/** Ends them all, or none when one is no longer open at its `revision`. */
		endAll: method(obj({ as: EndedAs, ideas: arr(obj({ idea: IdeaId, revision: int() })) })),
		/** The open ideas, and those started at or after `since`. */
		current: method(obj({ since: int() }), arr(Idea)),
		/** The ideas a suggestion waits on. */
		suggested: method(obj({}), arr(IdeaId)),
		waiting: method(obj({}), int()),
		/** Keeps each that can be taken; `dry`: only says which. */
		suggest: method(obj({ suggestions: arr(Suggested), dry: bool() }), arr(Taken)),
		accept: method(obj({ suggestion: IdeaId, title: str(), text: str() })),
		decline: method(obj({ suggestion: IdeaId })),
		/** Takes the idea off the list as started, unless it is no longer open at `revision`. */
		started: method(obj({ idea: IdeaId, revision: int(), task: str() })),
		/** Whether the idea goes to the other machine although it is for no repository. */
		tick: method(obj({ idea: IdeaId, on: bool() })),
		/** Every path of a clone that an idea names. */
		sources: method(obj({}), arr(str())),
		/** The ideas that go to the other machine on these terms. */
		shared: method(obj({ terms: Terms }), arr(Idea)),
		/** At main: the other machine's changes for this one's. `run` names main's count. */
		answerOther: method(obj({ terms: Terms, run: str(), asked: Asked }), Answered),
		/** At the other machine: what main has to be told, but for the ideas it refused already. */
		askMain: method(obj({ terms: Terms, skip: arr(str()) }), Told),
		/** At the other machine: takes main's answer, after telling it that `told` leave. */
		takeAnswer: method(obj({ terms: Terms, answered: Answered, told: arr(str()) })),
		/** At main: claims an idea for the other machine's `session`; why not, or `""`. */
		lend: method(
			obj({ terms: Terms, idea: IdeaId, since: int(), session: str(), name: str(), starting: bool() }),
			str(),
		),
		conflicts: queries(Conflict, { waiting: obj({}) }),
		/** Whether a person has yet to choose between two versions of it. */
		conflicted: method(obj({ idea: IdeaId }), bool()),
		/** Writes what a person chose between two versions: at `revision` here, and `theirs` there. */
		settle: method(obj({ side: Side, idea: IdeaId, revision: int(), draft: Content, theirs: Words })),
	},
});

/** A row as the plugin's readers get it. */
function idea({ key: _key, edited: _edited, state, sources, ...row }: Row): Idea {
	return { ...row, sources: [...sources], state: state as Idea["state"] };
}

const inState = (state: Idea["state"]) => query(Rows).where((row) => eq(row.state, state));

const termsOf = ({ side, ...terms }: Static<typeof Terms>): Parameters<typeof sharedNow>[1] => ({
	...terms,
	side: side === "main" ? "main" : "other",
});

/** The draft as it is kept; refused when it can't be an idea. */
function checked(draft: Content) {
	const title = draft.title.trim();
	const text = trimmed(draft.text);
	const why = problem(title, text);
	if (why !== undefined) throw refused(why);
	return { title, key: titleKey(title), text, sources: [...new Set(draft.sources)] };
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(IdeasStore, (_params, self) => {
		const rows = self.table(Rows);
		const suggestions = self.table(Suggestions);
		const questions = self.table(Questions);
		const synced = self.table(Synced);
		const allQuestions = async (tx: Tx) => {
			const found = [];
			for await (const row of tx.rows(questions, query(Questions))) found.push(row);
			return found;
		};
		const allSuggestions = async (tx: Tx) => {
			const found = [];
			for await (const row of tx.rows(suggestions, query(Suggestions))) found.push(row);
			return found;
		};
		/** Writes a change of an idea. What was suggested of it no longer fits. */
		const change = async (tx: Tx, row: Row, next: Partial<Omit<Row, "idea" | "revision">>, worked = false) => {
			// A claim ends with the idea: it is only for work that is still to do.
			const ends = next.state !== undefined ? { claim: "", claimedBy: "", claimAway: false } : {};
			tx.update(rows, { idea: row.idea }, { ...next, ...ends, revision: row.revision + 1 });
			for (const { suggestion, ideas } of await allSuggestions(tx)) {
				if (ideas.includes(row.idea)) tx.delete(suggestions, { suggestion });
			}
			// Answers that were worked in are why it changes: it isn't asked about again.
			const asked = await tx.get(questions, { idea: row.idea });
			if (asked !== undefined && !(worked && asked.state === "settled")) tx.delete(questions, { idea: row.idea });
		};
		const gone = async (tx: Tx, id: string) => {
			tx.delete(rows, { idea: id });
			tx.delete(questions, { idea: id });
			for (const { suggestion, ideas } of await allSuggestions(tx)) {
				if (ideas.includes(id)) tx.delete(suggestions, { suggestion });
			}
		};
		/** What an exchange with the other machine reads and writes in one commit. */
		const access = async (tx: Tx): Promise<Access> => {
			const known: SyncedRow[] = [];
			for await (const row of tx.rows(synced, query(Synced))) known.push(row);
			return {
				rows: await all(tx, query(Rows)),
				synced: known,
				add: (row) => tx.put(rows, { ...row, sources: [...row.sources] }),
				change: (row, next) => change(tx, row, next),
				touch: (id, { sources, ...next }) =>
					tx.update(rows, { idea: id }, { ...next, ...(sources === undefined ? {} : { sources: [...sources] }) }),
				remove: (id) => gone(tx, id),
				note: ({ agreed, sent, theirs, settled, ...row }) =>
					tx.put(synced, {
						...row,
						agreed: [...agreed],
						sent: [...sent],
						theirs: [...theirs],
						settled: [...settled],
					}),
				forget: (id) => tx.delete(synced, { idea: id }),
			};
		};
		const all = async (tx: Tx, where: ReturnType<typeof inState>) => {
			const found: Row[] = [];
			for await (const row of tx.rows(rows, where)) found.push(row);
			return found;
		};
		const rowOf = async (tx: Tx, id: string) => {
			const row = await tx.get(rows, { idea: id });
			if (row === undefined) throw refused("This idea is gone.");
			return row;
		};
		const titled = (tx: Tx, key: string) =>
			all(
				tx,
				query(Rows).where((row) => eq(row.key, key)),
			);
		/** Refuses a title that an open idea has, `own` apart. */
		const free = async (tx: Tx, key: string, ...own: readonly string[]) => {
			if ((await titled(tx, key)).some((row) => row.state === "open" && !own.includes(row.idea))) {
				throw refused("An open idea has this title already.");
			}
		};
		/** An open idea that is still at `revision`. */
		const openAt = async (tx: Tx, id: string, revision: number) => {
			const row = await rowOf(tx, id);
			if (row.state !== "open") throw refused("Only an open idea can be edited.");
			if (row.revision !== revision) throw refused("This idea changed since you opened it.");
			return row;
		};
		/** Why `each` can't be suggested. What a model wrote is checked as an agent's own edit is. */
		const unfit = async (
			tx: Tx,
			{ kind, ideas, keep, title, text, mark }: Suggested,
			marks: ReadonlySet<string>,
			busy: ReadonlySet<string>,
		): Promise<string | undefined> => {
			if (marks.has(mark)) return "it was suggested before";
			if (new Set(ideas.map(({ idea: id }) => id)).size !== ideas.length) return "it names an idea twice";
			if (ideas.length < (kind === "merge" ? 2 : 1) || (kind !== "merge" && ideas.length > 1)) {
				return "it names too few or too many ideas";
			}
			if (ideas.some(({ idea: id }) => busy.has(id))) return "another suggestion waits on one of its ideas";
			const about: Row[] = [];
			for (const { idea: id, revision } of ideas) {
				const row = await tx.get(rows, { idea: id });
				if (row?.revision !== revision) return "one of its ideas changed";
				if (row.state !== "open" && !(kind === "merge" && row.state === "started" && id === keep)) {
					return "one of its ideas isn't open";
				}
				about.push(row);
			}
			if (kind === "done" || kind === "obsolete") return undefined;
			const stays = about.find((row) => row.idea === keep);
			if (stays === undefined) return "it doesn't say which idea stays";
			const clones = (row: Row) => JSON.stringify([...row.sources].sort());
			if (about.some((row) => clones(row) !== clones(stays))) return "its ideas are for different repositories";
			// A running task's prompt isn't touched.
			if (stays.state === "started") return text === "" ? undefined : "it changes a started idea";
			if (revealed(text) !== text || revealed(title) !== title) return "its text has hidden characters";
			const wrong = problem(title.trim(), trimmed(text));
			if (wrong !== undefined) return wrong;
			if (kind === "clarify" && (await tx.get(questions, { idea: keep }))?.state !== "answered") {
				return "its questions aren't answered";
			}
			if (kind !== "merge" && trimmed(text) === stays.text && title.trim() === stays.title)
				return "it changes nothing";
			const key = titleKey(title);
			const clash = (await titled(tx, key)).some(
				(row) => row.state === "open" && !about.some((each) => each.idea === row.idea),
			);
			return clash ? "an open idea has its title" : undefined;
		};
		return {
			suggestions: self.queries(
				suggestions,
				{
					map: ({ suggestion, kind, ideas, keep, title, text, why, evidence, at }): Suggestion => ({
						suggestion,
						kind: kind as Suggestion["kind"],
						ideas: [...ideas],
						keep,
						title,
						text,
						why,
						evidence: [...evidence],
						at,
					}),
					reads: ["suggestion", "kind", "ideas", "keep", "title", "text", "why", "evidence", "at"],
				},
				{
					waiting: (_args: Record<never, never>) =>
						query(Suggestions)
							.where((row) => eq(row.state, "waiting"))
							.orderBy((row) => row.at, "desc"),
				},
			),
			questions: self.queries(
				questions,
				{
					map: ({ idea: id, questions: now, at }): AskedOf => ({
						idea: id,
						questions: now.map(({ question, options }) => ({ question, options: [...options] })),
						at,
					}),
					reads: ["idea", "questions", "at"],
				},
				{
					waiting: (_args: Record<never, never>) =>
						query(Questions)
							.where((row) => eq(row.state, "asked"))
							.orderBy((row) => row.at, "desc"),
				},
			),
			rows: self.queries(
				rows,
				{
					map: idea,
					reads: [
						"idea",
						"title",
						"key",
						"sources",
						"text",
						"session",
						"by",
						"createdAt",
						"revision",
						"state",
						"endedAt",
						"task",
						"into",
						"rewritten",
						"claim",
						"claimedBy",
						"away",
						"taskAway",
						"claimAway",
						"ticked",
					],
				},
				{
					open: (_args: Record<never, never>) => inState("open").orderBy((row) => row.createdAt, "desc"),
					ended: (_args: Record<never, never>) =>
						query(Rows)
							.where((row) =>
								or(
									eq(row.state, "dropped"),
									eq(row.state, "done"),
									eq(row.state, "merged"),
									eq(row.state, "started"),
								),
							)
							.orderBy((row) => row.endedAt, "desc"),
				},
			),
			known: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = [...(await all(tx, inState("open"))), ...(await all(tx, inState("dropped")))];
					return found.map(idea).sort((a, b) => b.createdAt - a.createdAt);
				}, ctx),
			read: ({ idea: id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { idea: id });
					return row === undefined ? [] : [idea(row)];
				}, ctx),
			edited: ({ idea: id }, ctx) => self.tx(async (tx) => (await rowOf(tx, id)).edited, ctx),
			add: ({ draft, session, by }, ctx) =>
				self.tx(async (tx) => {
					const made = checked(draft);
					const same = await titled(tx, made.key);
					if (same.some((row) => row.state === "open")) throw refused("An open idea has this title already.");
					if (session !== "") {
						// A dropped one means that the person said no. They may change their own mind.
						if (same.some((row) => row.state === "dropped")) {
							throw refused("The person dropped an idea with this title, so don't record it again.");
						}
						const open = await all(tx, inState("open"));
						if (open.filter((row) => row.session === session).length >= OPEN_PER_SESSION) {
							throw refused(
								`This session has ${OPEN_PER_SESSION} open ideas, the most it may; tell the person about this one instead.`,
							);
						}
					}
					const id = uuidv7();
					tx.put(rows, {
						...made,
						idea: id,
						session,
						by,
						createdAt: epochNow(),
						revision: 1,
						state: "open",
						endedAt: 0,
						task: "",
						edited: false,
						into: "",
						rewritten: false,
						claim: "",
						claimedBy: "",
						away: false,
						taskAway: false,
						claimAway: false,
						ticked: false,
					});
					return { idea: id };
				}, ctx),
			edit: ({ idea: id, revision, draft }, ctx) =>
				self.tx(async (tx) => {
					const row = await openAt(tx, id, revision);
					const made = checked(draft);
					await free(tx, made.key, id);
					await change(tx, row, { ...made, edited: true });
					return null;
				}, ctx),
			revise: ({ idea: id, revision, title, text, sources, session, allowed, dry }, ctx) =>
				self.tx(async (tx) => {
					const row = await openAt(tx, id, revision);
					const before = { title: row.title, text: row.text, sources: [...row.sources] };
					const made = checked({
						title: title ?? before.title,
						text: text ?? before.text,
						sources: sources ?? before.sources,
					});
					const after = { title: made.title, text: made.text, sources: made.sources };
					if (JSON.stringify(after) === JSON.stringify(before)) throw refused("This edit changes nothing.");
					await free(tx, made.key, id);
					if (made.key !== row.key && (await titled(tx, made.key)).some((other) => other.state === "dropped")) {
						throw refused("The person dropped an idea with this title, so don't use it.");
					}
					const asks = row.session !== session || row.edited;
					if (!dry) {
						if (asks && !allowed) throw refused("A person has to allow this edit first.");
						await change(tx, row, made);
					}
					return { asks, before, after };
				}, ctx),
			end: ({ idea: id, as }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state !== "open" && !(as === "done" && row.state === "dropped")) return null;
					await change(tx, row, { state: as, endedAt: epochNow() });
					return null;
				}, ctx),
			restore: ({ idea: id }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state === "open") return null;
					await free(tx, row.key, id);
					await change(tx, row, { state: "open", endedAt: 0, task: "", taskAway: false, into: "" });
					return null;
				}, ctx),
			// A claim says who works on the idea, not what the idea is: its revision and what is suggested stay.
			claim: ({ idea: id, session, name }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state !== "open") throw refused("Only an open idea can be claimed.");
					if (row.claim !== "" && row.claim !== session) {
						throw refused(`${row.claimedBy} has claimed this idea already.`);
					}
					tx.update(rows, { idea: id }, { claim: session, claimedBy: name, claimAway: false });
					return null;
				}, ctx),
			unclaim: ({ idea: id, session }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (session !== "" && row.claim !== "" && row.claim !== session) {
						throw refused(`${row.claimedBy} has claimed this idea, so only it or a person releases it.`);
					}
					tx.update(rows, { idea: id }, { claim: "", claimedBy: "", claimAway: false });
					return null;
				}, ctx),
			claimants: (_args, ctx) =>
				self.tx(async (tx) => {
					const open = await all(tx, inState("open"));
					return [...new Set(open.flatMap(({ claim, claimAway }) => (claim === "" || claimAway ? [] : [claim])))];
				}, ctx),
			lapse: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					for (const row of await all(tx, inState("open"))) {
						if (!row.claimAway && sessions.includes(row.claim))
							tx.update(rows, { idea: row.idea }, { claim: "", claimedBy: "" });
					}
					return null;
				}, ctx),
			endAll: ({ as, ideas }, ctx) =>
				self.tx(async (tx) => {
					const found: Row[] = [];
					for (const { idea: id, revision } of ideas) {
						const row = await rowOf(tx, id);
						if (row.state !== "open" || row.revision !== revision) {
							throw refused(
								`${JSON.stringify(row.title)} changed since the person was asked: every idea stays as it was.`,
							);
						}
						found.push(row);
					}
					const endedAt = epochNow();
					for (const row of found) {
						await change(tx, row, { state: as, endedAt });
					}
					return null;
				}, ctx),
			current: ({ since }, ctx) =>
				self.tx(async (tx) => {
					const started = (await all(tx, inState("started"))).filter(({ endedAt }) => endedAt >= since);
					return [...(await all(tx, inState("open"))), ...started].map(idea);
				}, ctx),
			suggested: (_args, ctx) =>
				self.tx(async (tx) => {
					const waiting = (await allSuggestions(tx)).filter(({ state }) => state === "waiting");
					return [...new Set(waiting.flatMap(({ ideas }) => ideas))];
				}, ctx),
			waiting: (_args, ctx) =>
				self.tx(async (tx) => {
					const suggested = (await allSuggestions(tx)).filter(({ state }) => state === "waiting");
					return suggested.length + (await allQuestions(tx)).filter(({ state }) => state === "asked").length;
				}, ctx),
			asked: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(await allQuestions(tx)).map(({ idea: id, round, earlier, questions: now, state }) => ({
							idea: id,
							round,
							state: state as AskedIdea["state"],
							questions: [...earlier, ...now],
						})),
					ctx,
				),
			ask: ({ idea: id, revision, questions: made }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { idea: id });
					if (row?.state !== "open" || row.revision !== revision) return { refused: "the idea changed" };
					if (made.length === 0) return { refused: "it asks nothing" };
					const before = await tx.get(questions, { idea: id });
					if (before !== undefined && (before.state !== "answered" || before.round >= ROUNDS)) {
						return { refused: "it was asked about already" };
					}
					tx.put(questions, {
						idea: id,
						round: (before?.round ?? 0) + 1,
						earlier: before === undefined ? [] : [...before.earlier, ...before.questions],
						questions: made.map((each) => ({ ...each, options: [...each.options], answer: "" })),
						state: "asked",
						at: epochNow(),
					});
					return { refused: "" };
				}, ctx),
			answer: ({ idea: id, answers }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(questions, { idea: id });
					if (found?.state !== "asked") throw refused("These questions are gone: the idea changed.");
					if (answers.length !== found.questions.length) throw refused("There is an answer for each question.");
					if (answers.every((each) => each.trim() === "")) throw refused("Answer at least one question.");
					const said = found.questions.map((each, at) => ({ ...each, answer: answers[at]!.trim() }));
					tx.update(questions, { idea: id }, { questions: said, state: "answered" });
					return null;
				}, ctx),
			leaveRough: ({ idea: id }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(questions, { idea: id });
					if (found?.state === "asked") tx.update(questions, { idea: id }, { state: "rough" });
					return null;
				}, ctx),
			suggest: ({ suggestions: made, dry }, ctx) =>
				self.tx(async (tx) => {
					const before = await allSuggestions(tx);
					const marks = new Set(before.map(({ mark }) => mark));
					const busy = new Set(before.flatMap(({ state, ideas }) => (state === "waiting" ? ideas : [])));
					const taken: { refused: string }[] = [];
					for (const each of made) {
						const why = await unfit(tx, each, marks, busy);
						taken.push({ refused: why ?? "" });
						if (why !== undefined) continue;
						marks.add(each.mark);
						for (const { idea: id } of each.ideas) busy.add(id);
						if (dry) continue;
						if (each.kind === "clarify") tx.update(questions, { idea: each.keep }, { state: "settled" });
						const { kind, keep, title, text, why: reason, evidence, mark } = each;
						tx.put(suggestions, {
							suggestion: uuidv7(),
							kind,
							ideas: each.ideas.map(({ idea: id }) => id),
							keep,
							title: title.trim(),
							text: trimmed(text),
							why: reason,
							evidence: [...evidence],
							mark,
							state: "waiting",
							at: epochNow(),
						});
					}
					return taken;
				}, ctx),
			accept: ({ suggestion: id, title, text }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(suggestions, { suggestion: id });
					if (found?.state !== "waiting") throw refused("This suggestion is gone: one of its ideas changed.");
					// Every one is as it was suggested: a change would have taken the suggestion away.
					const about = await Promise.all(found.ideas.map((each) => rowOf(tx, each)));
					const ended = about.filter((row) => row.idea !== found.keep);
					const endedAt = epochNow();
					const as =
						found.kind === "done"
							? { state: "done" }
							: found.kind === "obsolete"
								? { state: "dropped" }
								: { state: "merged", into: found.keep };
					for (const row of ended) await change(tx, row, { ...as, endedAt });
					const keep = about.find((row) => row.idea === found.keep);
					if (keep !== undefined && found.text !== "") {
						const made = checked({ title, text, sources: [...keep.sources] });
						// A query in this commit still finds the merged ones open.
						await free(tx, made.key, ...found.ideas);
						await change(tx, keep, { ...made, edited: true, rewritten: true }, found.kind === "clarify");
					}
					return null;
				}, ctx),
			decline: ({ suggestion: id }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(suggestions, { suggestion: id });
					if (found?.state === "waiting") tx.update(suggestions, { suggestion: id }, { state: "declined" });
					return null;
				}, ctx),
			started: ({ idea: id, revision, task }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { idea: id });
					if (row?.state !== "open" || row.revision !== revision) return null;
					await change(tx, row, { state: "started", endedAt: epochNow(), task, taskAway: false });
					return null;
				}, ctx),
			tick: ({ idea: id, on }, ctx) =>
				self.tx(async (tx) => {
					await rowOf(tx, id);
					tx.update(rows, { idea: id }, { ticked: on });
					return null;
				}, ctx),
			sources: (_args, ctx) =>
				self.tx(async (tx) => [...new Set((await all(tx, query(Rows))).flatMap(({ sources }) => sources))], ctx),
			shared: ({ terms }, ctx) =>
				self.tx(async (tx) => {
					const lent = await access(tx);
					const which = sharedNow(lent, termsOf(terms));
					return lent.rows.filter((row) => which.includes(row.idea)).map(idea);
				}, ctx),
			answerOther: ({ terms, run, asked }, ctx) =>
				self.tx(async (tx) => answer(await access(tx), termsOf(terms), run, asked), ctx),
			askMain: ({ terms, skip }, ctx) => self.tx(async (tx) => ask(await access(tx), termsOf(terms), skip), ctx),
			takeAnswer: ({ terms, answered, told }, ctx) =>
				self.tx(async (tx) => {
					await take(await access(tx), termsOf(terms), answered, told);
					return null;
				}, ctx),
			lend: ({ terms, starting, ...asked }, ctx) =>
				self.tx(async (tx) => lend(await access(tx), termsOf(terms), asked, starting), ctx),
			conflicts: self.queries(
				synced,
				{ map: ({ idea: id, theirs }): Conflict => ({ idea: id, theirs: theirs[0]! }), reads: ["idea", "theirs"] },
				{ waiting: (_args: Record<never, never>) => query(Synced).where((row) => eq(row.conflict, true)) },
			),
			conflicted: ({ idea: id }, ctx) =>
				self.tx(async (tx) => (await tx.get(synced, { idea: id }))?.conflict === true, ctx),
			settle: ({ side, idea: id, revision, draft, theirs }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.revision !== revision || !settle(await access(tx), side, id, theirs)) {
						throw refused("One of the versions changed since you opened them. Read them again.");
					}
					const made = checked(draft);
					await change(tx, row, { ...made, edited: true });
					return null;
				}, ctx),
		};
	});
}
