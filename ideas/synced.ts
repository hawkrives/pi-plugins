// What this Pi and the other one last agreed of each idea, and the exchange of what changed since. An idea has changed
// when it no longer reads as it was agreed, so nothing that changes one has to say so. Everything here runs in one
// commit of the store.

import { arr, bool, int, json, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import type { Idea } from "./contract.ts";
import { problem, titleKey, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";
import {
	isPlainProject,
	isProject,
	mayShare,
	merge,
	Shared,
	Side,
	same,
	Words,
	wordsOf,
} from "./shared.ts";
import type { Row } from "./store.ts";

/** How many copies that main hasn't answered are kept. */
const UNANSWERED = 10;

export const Synced = ideasPlugin.table("synced", {
	version: 1,
	columns: {
		idea: str(),
		/** At main: raised by every change, over all ideas. Elsewhere 0. */
		version: int(),
		/** The idea as both have it; none until main has answered. */
		agreed: json(arr(Shared, { max: 1 }), { version: 1 }),
		/** What was sent and not yet answered, the latest last: main may have any of them. */
		sent: json(arr(Shared, { max: UNANSWERED }), { version: 1 }),
		/** The other machine's words, while a person has to choose. */
		theirs: json(arr(Words, { max: 1 }), { version: 1 }),
		/** Whether there are any. */
		conflict: bool(),
		/** At main: the other machine's words that a person here has answered. */
		settled: json(arr(Words, { max: 1 }), { version: 1 }),
		/**
		 * `here`: the idea moved to an owner that isn't shared, and the other machine is told or has been. `leaving`: it has
		 * yet to be told. `there`: it moved on the other machine, and this copy is this one's own. `""`: it is shared.
		 */
		gone: str(),
	},
	key: ["idea"],
});

export type SyncedRow = {
	readonly idea: string;
	readonly version: number;
	readonly agreed: readonly Shared[];
	readonly sent: readonly Shared[];
	readonly theirs: readonly Words[];
	readonly conflict: boolean;
	readonly settled: readonly Words[];
	readonly gone: string;
};
const FRESH = { version: 0, agreed: [], sent: [], theirs: [], conflict: false, settled: [], gone: "" } as const;

/** What the clones on this machine are called: a path and its project. A clone whose remote names none is left out. */
export const Clones = arr(obj({ path: str(), project: str() }));
type Clones = Static<typeof Clones>;

/** Who this Pi is in the pair, whose repositories it shares, and its clones. */
export const Terms = obj({ side: Side, owners: arr(str()), clones: Clones });
export type Terms = Static<typeof Terms>;

const Ids = arr(str({ max: 100 }), { max: 5000 });
const Conflicts = arr(obj({ idea: str({ max: 100 }), words: Words }), { max: 200 });

const TOLD = {
	changes: arr(Shared, { max: 500 }),
	/** The ideas it no longer shares. */
	leaving: Ids,
	/** Its words that clash with main's, all of them. */
	conflicts: Conflicts,
};
/** What the other machine has to tell main. `more`: not all of it fits in one message. */
export const Told = obj({ ...TOLD, more: bool() });
export type Told = Static<typeof Told>;

/** What it asks main. */
export const Asked = obj({
	/** The last of main's changes it has, in the count that `run` names. */
	since: int({ min: 0 }),
	run: str({ max: 100 }),
	...TOLD,
});
export type Asked = Static<typeof Asked>;

const Change = obj({
	idea: str({ max: 100 }),
	/** None: main no longer shares it. */
	now: arr(Shared, { max: 1 }),
	settled: arr(Words, { max: 1 }),
});
type Change = Static<typeof Change>;

/** What main answers. */
export const Answered = obj({
	run: str({ max: 100 }),
	/** The last change told. */
	upTo: int({ min: 0 }),
	more: bool(),
	changes: arr(Change, { max: 5000 }),
	/** The ideas main doesn't take. */
	refused: Ids,
});
export type Answered = Static<typeof Answered>;

/** About how many characters of ideas go in one message. One idea always does. */
const BATCH = 400_000;

/** What the store lends for one commit. */
export type Access = {
	readonly rows: readonly Row[];
	readonly synced: readonly SyncedRow[];
	readonly add: (row: Row) => void;
	/** Writes `next` to `row`, as any change of an idea is written. */
	readonly change: (row: Row, next: Partial<Omit<Row, "idea" | "revision">>) => Promise<void>;
	/** Writes what is no change of the idea itself. */
	readonly touch: (idea: string, next: Partial<Omit<Row, "idea" | "revision">>) => void;
	/** Takes the idea away, and what waits on it. */
	readonly remove: (idea: string) => Promise<void>;
	readonly note: (row: SyncedRow) => void;
	readonly forget: (idea: string) => void;
};

/** Every idea and what was agreed of it, read once and kept as they change: a query wouldn't see this commit's writes. */
class Book {
	readonly rows = new Map<string, Row>();
	readonly synced = new Map<string, SyncedRow>();
	readonly #access: Access;
	readonly #terms: Terms;
	readonly #projects: ReadonlyMap<string, string>;

	constructor(access: Access, terms: Terms) {
		this.#access = access;
		this.#terms = terms;
		this.#projects = new Map(terms.clones.map(({ path, project }) => [path, project]));
		for (const row of access.rows) this.rows.set(row.idea, row);
		for (const row of access.synced) this.synced.set(row.idea, row);
	}

	/** The projects of `sources`; `undefined` when one can't be told, which says nothing of whether it may leave. */
	#reposOf(sources: readonly string[]): string[] | undefined {
		const found = sources.map((source) => (isProject(source) ? source : this.#projects.get(source)));
		return found.includes(undefined) ? undefined : [...new Set(found as string[])];
	}

	/** The idea as both machines write it. */
	shared(row: Row): Shared | undefined {
		const repos = this.#reposOf(row.sources) ?? this.synced.get(row.idea)?.agreed[0]?.repos;
		if (repos === undefined) return undefined;
		const { side } = this.#terms;
		const on = (away: boolean): Side => (away === (side === "main") ? "other" : "main");
		return {
			idea: row.idea,
			title: row.title,
			text: row.text,
			repos: [...repos],
			session: row.session,
			by: row.by,
			recordedOn: on(row.away),
			createdAt: row.createdAt,
			state: row.state as Idea["state"],
			endedAt: row.endedAt,
			task: row.task,
			// What isn't there is on no side: one way to write it, so that it never reads as a change.
			taskOn: row.task === "" ? "main" : on(row.taskAway),
			into: row.into,
			rewritten: row.rewritten,
			edited: row.edited,
			claim: row.claim,
			claimedBy: row.claimedBy,
			claimOn: row.claim === "" ? "main" : on(row.claimAway),
		};
	}

	/** `may`: it is shared. `left`: a person moved it where it isn't, or unticked it. `no`: neither. */
	standing(row: Row): "may" | "left" | "no" {
		const repos = this.#reposOf(row.sources);
		// A clone that can't be read now is no reason to take the idea from the other machine.
		if (repos === undefined) return "no";
		if (mayShare(repos, row.ticked, this.#terms.owners)) return "may";
		const known = this.synced.get(row.idea);
		const before = known?.agreed[0] ?? known?.sent[0];
		if (known === undefined || known.gone !== "" || before === undefined) return "no";
		// The list of owners changed, and not the idea: it stays where it is.
		const moved = !same([...repos].sort(), [...before.repos].sort()) || (repos.length === 0 && !row.ticked);
		return moved ? "left" : "no";
	}

	/** Whether this Pi takes what the other says of an idea. One for no repository was ticked there. */
	takes(idea: Shared): boolean {
		return mayShare(idea.repos, true, this.#terms.owners);
	}

	note(idea: string, next: Partial<Omit<SyncedRow, "idea">>): void {
		const changed = { ...(this.synced.get(idea) ?? { idea, ...FRESH }), ...next };
		const row = { ...changed, conflict: changed.theirs.length > 0 };
		this.synced.set(idea, row);
		this.#access.note(row);
	}

	/** Writes `idea` to this machine's copy, or makes one. */
	async write(idea: Shared): Promise<void> {
		const { side } = this.#terms;
		const away = (on: Side) => on !== side;
		const before = this.rows.get(idea.idea);
		const next = {
			title: idea.title,
			key: titleKey(idea.title),
			text: idea.text,
			sources: this.#sourcesOf(idea.repos, before?.sources ?? []),
			session: idea.session,
			by: idea.by,
			createdAt: idea.createdAt,
			state: idea.state,
			endedAt: idea.endedAt,
			task: idea.task,
			into: idea.into,
			rewritten: idea.rewritten,
			edited: idea.edited,
			claim: idea.claim,
			claimedBy: idea.claimedBy,
			away: away(idea.recordedOn),
			taskAway: idea.task !== "" && away(idea.taskOn),
			claimAway: idea.claim !== "" && away(idea.claimOn),
			ticked: before?.ticked === true || idea.repos.length === 0,
		};
		if (before === undefined) {
			const row = { ...next, idea: idea.idea, revision: 1 };
			this.#access.add(row);
			this.rows.set(idea.idea, row);
			return;
		}
		const differs = Object.entries(next).some(([key, value]) => !same(value, before[key as keyof Row]));
		if (!differs) return;
		// A claim says who works on the idea, not what the idea is: as in the store, its revision stays.
		const { claim: _c, claimedBy: _b, claimAway: _a, ...said } = next;
		const reads = Object.entries(said).some(([key, value]) => !same(value, before[key as keyof Row]));
		if (reads) {
			await this.#access.change(before, next);
			this.rows.set(idea.idea, { ...before, ...next, revision: before.revision + 1 });
		} else {
			const { claim, claimedBy, claimAway } = next;
			this.claim(before, { claim, claimedBy, claimAway });
		}
	}

	claim(row: Row, next: Pick<Row, "claim" | "claimedBy" | "claimAway">): void {
		this.#access.touch(row.idea, next);
		this.rows.set(row.idea, { ...row, ...next });
	}

	async remove(idea: string): Promise<void> {
		await this.#access.remove(idea);
		this.rows.delete(idea);
	}

	forget(idea: string): void {
		this.#access.forget(idea);
		this.synced.delete(idea);
	}

	/** This machine's paths for `repos`: those the idea has already, then a clone, then the project's own name. */
	#sourcesOf(repos: readonly string[], now: readonly string[]): string[] {
		if (now.every((source) => !isProject(source)) && same(this.#reposOf(now), repos)) return [...now];
		return repos.map(
			(repo) =>
				now.find((source) => this.#projects.get(source) === repo) ??
				this.#terms.clones.find(({ project }) => project === repo)?.path ??
				repo,
		);
	}

	/** Names by its path each repository that has been cloned here since. Nobody reads it as a change. */
	settle(): void {
		for (const row of this.rows.values()) {
			if (!row.sources.some(isProject)) continue;
			const sources = this.#sourcesOf(row.sources, row.sources);
			if (same(sources, row.sources)) continue;
			this.#access.touch(row.idea, { sources });
			this.rows.set(row.idea, { ...row, sources });
		}
	}

	get top(): number {
		return Math.max(0, ...[...this.synced.values()].map(({ version }) => version));
	}
}

/** The ideas that go to the other machine, as a person sees them before they agree. */
export function sharedNow(access: Access, terms: Terms): string[] {
	const book = new Book(access, terms);
	return access.rows.filter((row) => book.standing(row) === "may").map(({ idea }) => idea);
}

/** At main: counts what changed here since it was last looked at. */
function count(book: Book): void {
	book.settle();
	let top = book.top;
	for (const row of [...book.rows.values()]) {
		const known = book.synced.get(row.idea);
		const standing = book.standing(row);
		if (standing === "left") {
			book.note(row.idea, { version: ++top, gone: "here", theirs: [], settled: [] });
			continue;
		}
		const now = book.shared(row);
		if (standing !== "may" || now === undefined || known?.gone === "there") continue;
		if (known === undefined || known.gone === "here" || !same(now, known.agreed[0])) {
			book.note(row.idea, { version: ++top, agreed: [now], gone: "" });
		}
	}
}

/** What the other machine says an idea is, unless it can't be one. */
function sound(idea: Shared): boolean {
	return (
		problem(idea.title, idea.text) === undefined &&
		idea.title === idea.title.trim() &&
		idea.text === trimmed(idea.text) &&
		idea.repos.every(isPlainProject) &&
		new Set(idea.repos).size === idea.repos.length
	);
}

/** At main: takes what the other machine changed, unless it changed here meanwhile, and tells it what changed here. */
export async function answer(
	access: Access,
	terms: Terms,
	run: string,
	asked: Asked,
): Promise<Answered> {
	const book = new Book(access, terms);
	count(book);
	// Another count, or one this Pi has never reached (it was restored from a backup): all of it is told again.
	const since = asked.run === run && asked.since <= book.top ? asked.since : 0;
	let top = book.top;
	const refused: string[] = [];
	for (const idea of asked.changes) {
		const known = book.synced.get(idea.idea);
		const row = book.rows.get(idea.idea);
		// It changed here as well: the other machine hears of that below, joins the two and sends it again.
		if (known !== undefined && known.gone !== "there" && known.version > since) continue;
		const own = row !== undefined && (known === undefined || known.gone !== "" || book.standing(row) !== "may");
		if (own || !sound(idea) || !book.takes(idea)) {
			refused.push(idea.idea);
			continue;
		}
		await book.write(idea);
		book.note(idea.idea, { version: ++top, agreed: [idea], gone: "" });
	}
	for (const id of asked.leaving) {
		const known = book.synced.get(id);
		if (known === undefined || known.gone !== "") continue;
		// Changed here since: it stays, as this machine's own.
		if (known.version <= since) await book.remove(id);
		book.note(id, { gone: "there", agreed: [], theirs: [], settled: [] });
	}
	const clashes = new Map(asked.conflicts.map(({ idea, words }) => [idea, words]));
	for (const known of [...book.synced.values()]) {
		const words = clashes.get(known.idea);
		if (words === undefined || known.gone !== "" || same(known.settled[0], words)) {
			if (known.conflict) book.note(known.idea, { theirs: [] });
		} else if (!same(known.theirs[0], words)) {
			book.note(known.idea, { theirs: [words], settled: [] });
		}
	}

	const due = [...book.synced.values()]
		.filter(({ version, gone }) => version > since && gone !== "there")
		.sort((a, b) => a.version - b.version);
	const changes: Change[] = [];
	let size = 0;
	let upTo = top;
	let more = false;
	for (const { idea, version, agreed, settled, gone } of due) {
		const [now] = agreed;
		if (gone === "here") changes.push({ idea, now: [], settled: [] });
		// An owner that is no longer listed: nothing more is said of its ideas.
		else if (now !== undefined && book.takes(now)) {
			size += now.text.length + 1000;
			if (changes.length > 0 && size > BATCH) {
				more = true;
				break;
			}
			changes.push({ idea, now: [now], settled: [...settled] });
		}
		upTo = version;
	}
	return { run, upTo: more ? upTo : top, more, changes, refused };
}

/** At the other machine: what main has to be told. `skip`: what it refused already. */
export function ask(
	access: Access,
	terms: Terms,
	skip: readonly string[],
): Told {
	const book = new Book(access, terms);
	book.settle();
	const changes: Shared[] = [];
	let size = 0;
	let more = false;
	for (const row of [...book.rows.values()]) {
		const known = book.synced.get(row.idea);
		const standing = book.standing(row);
		if (standing === "left") {
			book.note(row.idea, { gone: "leaving", sent: [], theirs: [] });
			continue;
		}
		const now = book.shared(row);
		if (standing !== "may" || now === undefined || known?.gone === "there" || skip.includes(row.idea)) continue;
		const [agreed] = known?.agreed ?? [];
		if (known?.conflict && agreed !== undefined && same(wordsOf(now), wordsOf(agreed))) {
			book.note(row.idea, { theirs: [] });
		}
		// Words that wait for a person stay here: main keeps its own.
		const waits = book.synced.get(row.idea)?.conflict === true && agreed !== undefined;
		const out = waits ? { ...now, ...wordsOf(agreed), rewritten: agreed.rewritten, edited: agreed.edited } : now;
		if (known?.gone === "" && same(out, agreed)) continue;
		size += out.text.length + 1000;
		if (changes.length > 0 && size > BATCH) {
			more = true;
			break;
		}
		changes.push(out);
		const before = (known?.sent ?? []).filter((each) => !same(each, out));
		book.note(row.idea, { sent: [...before, out].slice(-UNANSWERED), gone: "" });
	}
	const left = [...book.synced.values()];
	return {
		changes,
		more,
		leaving: left.filter(({ gone }) => gone === "leaving").map(({ idea }) => idea),
		conflicts: left.flatMap(({ idea, conflict }) => {
			const row = conflict ? book.rows.get(idea) : undefined;
			const now = row === undefined ? undefined : book.shared(row);
			return now === undefined ? [] : [{ idea, words: wordsOf(now) }];
		}),
	};
}

/** At the other machine: takes what main answered to `told`, the ideas that were said to leave. */
export async function take(
	access: Access,
	terms: Terms,
	{ changes }: Answered,
	told: readonly string[],
): Promise<void> {
	const book = new Book(access, terms);
	for (const id of told) if (book.synced.get(id)?.gone === "leaving") book.note(id, { gone: "here", agreed: [] });
	for (const {
		idea: id,
		now: [main],
		settled,
	} of changes) {
		const known = book.synced.get(id);
		const row = book.rows.get(id);
		const now = row === undefined ? undefined : book.shared(row);
		if (known?.gone === "here" || known?.gone === "leaving") continue;
		if (main === undefined) {
			if (known === undefined || known.gone === "there") continue;
			if (now !== undefined && !same(now, known.agreed[0])) {
				// Changed here since: it stays, as this machine's own.
				book.note(id, { gone: "there", agreed: [], sent: [], theirs: [] });
			} else {
				await book.remove(id);
				book.forget(id);
			}
			continue;
		}
		if (main.idea !== id || !sound(main) || !book.takes(main)) continue;
		if (now === undefined) {
			// One whose clone can't be read now keeps what it says until it can.
			if (row !== undefined) continue;
			await book.write(main);
			book.note(id, { agreed: [main], sent: [], theirs: [], gone: "" });
			continue;
		}
		// What this one sent is no change of main's, also when the answer to it never came.
		const base = known?.sent.find((each) => same(each, main)) ?? known?.agreed[0] ?? null;
		const joined = merge(base, now, main, settled[0] ?? null);
		// Words that waited for a person already still do, until both say the same or a person at main answered.
		const waits =
			known?.conflict === true &&
			!same(wordsOf(now), wordsOf(main)) &&
			!same(settled[0] ?? null, wordsOf(now));
		const idea = waits ? { ...joined.idea, ...wordsOf(now), rewritten: now.rewritten } : joined.idea;
		await book.write(idea);
		book.note(id, {
			agreed: [main],
			sent: [],
			theirs: joined.conflict || waits ? [wordsOf(main)] : [],
			gone: "",
		});
	}
}

/** Why an idea can't be taken for work on the other machine; `""`: it is now `session`'s. */
export function lend(
	access: Access,
	terms: Terms,
	asked: { readonly idea: string; readonly since: number; readonly session: string; readonly name: string },
	starting: boolean,
): string {
	const book = new Book(access, terms);
	count(book);
	const row = book.rows.get(asked.idea);
	const known = book.synced.get(asked.idea);
	if (row === undefined || known === undefined || known.gone !== "" || book.standing(row) !== "may") {
		return "The other machine doesn't share this idea.";
	}
	if (known.version > asked.since) return "This idea changed on the other machine. Read it again.";
	if (row.state !== "open") return "This idea isn't open any more.";
	if (known.conflict) return "This idea has two versions: choose one first.";
	if (starting) return "This idea is starting on the other machine.";
	if (row.claim !== "" && !(row.claimAway && row.claim === asked.session)) {
		return `${row.claimedBy} has claimed this idea already.`;
	}
	book.claim(row, { claim: asked.session, claimedBy: asked.name, claimAway: true });
	return "";
}

/** Keeps that a person chose between two versions of an idea. `theirs`: the other one, as they were shown it. */
export function settle(access: Access, side: Side, idea: string, theirs: Words): boolean {
	const known = access.synced.find((row) => row.idea === idea);
	if (known === undefined || !known.conflict || !same(known.theirs[0], theirs)) return false;
	const top = Math.max(...access.synced.map(({ version }) => version));
	// At main the other machine has to hear of it, also when the words here stay as they were.
	const answered = side === "main" ? { settled: [theirs], version: top + 1 } : {};
	access.note({ ...known, theirs: [], conflict: false, ...answered });
	return true;
}
