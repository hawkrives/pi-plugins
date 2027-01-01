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
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Content, EndedAs, Idea, IdeaId, messages, OPEN_PER_SESSION } from "./contract.ts";
import { problem, titleKey, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";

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
const Rows = evolveTable(RowsV1, (t) =>
	t.add("edited", bool({ default: false })).rows((row) => ({ edited: row.revision > 1 })),
);

type Row = RowOf<typeof columns> & { readonly edited: boolean };

export const IdeasStore = ideasPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		rows: queries(Idea, { open: obj({}), ended: obj({}) }),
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
		/** Ends them all, or none when one is no longer open at its `revision`. */
		endAll: method(obj({ as: EndedAs, ideas: arr(obj({ idea: IdeaId, revision: int() })) })),
		/** Takes the idea off the list as started, unless it is no longer open at `revision`. */
		started: method(obj({ idea: IdeaId, revision: int(), task: str() })),
	},
});

/** A row as the plugin's readers get it. */
function idea({ key: _key, edited: _edited, state, sources, ...row }: Row): Idea {
	return { ...row, sources: [...sources], state: state as Idea["state"] };
}

const inState = (state: Idea["state"]) => query(Rows).where((row) => eq(row.state, state));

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
		const free = async (tx: Tx, key: string, own: string) => {
			if ((await titled(tx, key)).some((row) => row.state === "open" && row.idea !== own)) {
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
		return {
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
					],
				},
				{
					open: (_args: Record<never, never>) => inState("open").orderBy((row) => row.createdAt, "desc"),
					ended: (_args: Record<never, never>) =>
						query(Rows)
							.where((row) => or(eq(row.state, "dropped"), eq(row.state, "done"), eq(row.state, "started")))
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
					});
					return { idea: id };
				}, ctx),
			edit: ({ idea: id, revision, draft }, ctx) =>
				self.tx(async (tx) => {
					await openAt(tx, id, revision);
					const made = checked(draft);
					await free(tx, made.key, id);
					tx.update(rows, { idea: id }, { ...made, revision: revision + 1, edited: true });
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
						tx.update(rows, { idea: id }, { ...made, revision: revision + 1 });
					}
					return { asks, before, after };
				}, ctx),
			end: ({ idea: id, as }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state !== "open" && !(as === "done" && row.state === "dropped")) return null;
					tx.update(rows, { idea: id }, { state: as, endedAt: epochNow(), revision: row.revision + 1 });
					return null;
				}, ctx),
			restore: ({ idea: id }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state === "open") return null;
					await free(tx, row.key, id);
					const next = { state: "open", endedAt: 0, task: "", revision: row.revision + 1 };
					tx.update(rows, { idea: id }, next);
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
						tx.update(rows, { idea: row.idea }, { state: as, endedAt, revision: row.revision + 1 });
					}
					return null;
				}, ctx),
			started: ({ idea: id, revision, task }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { idea: id });
					if (row?.state !== "open" || row.revision !== revision) return null;
					tx.update(rows, { idea: id }, { state: "started", endedAt: epochNow(), task, revision: revision + 1 });
					return null;
				}, ctx),
		};
	});
}
