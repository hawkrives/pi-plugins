// The ideas themselves: one row each. Every change checks and writes in one commit, so two can't take one title or
// pass a session's limit.

import {
	arr,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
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
import { Idea, IdeaId, messages, OPEN_PER_SESSION } from "./contract.ts";
import { problem, titleKey, trimmed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";

/** A refusal whose words people and agents read. */
export function refused(words: string) {
	const text = words.slice(0, 1000);
	return invalid("args", `ideas: ${text}`, { message: messages.message("failed", text) });
}

export const Draft = obj({ title: str(), text: str(), sources: arr(str()) });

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

const Rows = ideasPlugin.table("ideas", { version: 1, columns, key: ["idea"] });

type Row = RowOf<typeof columns>;

export const IdeasStore = ideasPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Idea, { open: obj({}), ended: obj({}) }),
		/** The open and dropped ideas. */
		known: method(obj({}), arr(Idea)),
		read: method(obj({ idea: IdeaId }), arr(Idea)),
		add: method(obj({ draft: Draft, session: str(), by: str() }), obj({ idea: IdeaId })),
		edit: method(obj({ idea: IdeaId, revision: int(), draft: Draft })),
		drop: method(obj({ idea: IdeaId })),
		restore: method(obj({ idea: IdeaId })),
		/** Takes the idea off the list as started, unless it is no longer open at `revision`. */
		started: method(obj({ idea: IdeaId, revision: int(), task: str() })),
	},
});

/** A row as the plugin's readers get it. */
function idea({ key: _key, state, sources, ...row }: Row): Idea {
	return { ...row, sources: [...sources], state: state as Idea["state"] };
}

const inState = (state: Idea["state"]) => query(Rows).where((row) => eq(row.state, state));

/** The draft as it is kept; refused when it can't be an idea. */
function checked(draft: Static<typeof Draft>) {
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
							.where((row) => or(eq(row.state, "dropped"), eq(row.state, "started")))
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
					});
					return { idea: id };
				}, ctx),
			edit: ({ idea: id, revision, draft }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state !== "open") throw refused("Only an open idea can be edited.");
					if (row.revision !== revision) throw refused("This idea changed since you opened it.");
					const made = checked(draft);
					await free(tx, made.key, id);
					tx.update(rows, { idea: id }, { ...made, revision: revision + 1 });
					return null;
				}, ctx),
			drop: ({ idea: id }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, id);
					if (row.state !== "open") return null;
					tx.update(rows, { idea: id }, { state: "dropped", endedAt: epochNow(), revision: row.revision + 1 });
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
