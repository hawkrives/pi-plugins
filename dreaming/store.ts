// The queue of messages to read, and how far each conversation was copied into it. A message is queued and its mark
// moved in one commit, and leaves the queue once a night read it: nothing is read twice.

import {
	arr,
	eq,
	type FacetHost,
	int,
	lt,
	method,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { QueuedMessage } from "./own.ts";
import { dreamingPlugin } from "./plugin.ts";

const Queue = dreamingPlugin.table("queue", {
	version: 1,
	columns: {
		key: str(),
		session: str(),
		conversation: str(),
		entry: int(),
		role: str(),
		person: str(),
		at: int(),
		text: str(),
	},
	key: ["key"],
});

const Marks = dreamingPlugin.table("marks", {
	version: 1,
	columns: { key: str(), session: str(), through: int() },
	key: ["key"],
});

/** A queued session's name and place, noted while it is open: Pi tells neither of an archived one. */
const Sessions = dreamingPlugin.table("sessions", {
	version: 1,
	columns: { session: str(), name: str(), parent: str() },
	key: ["session"],
});

/** What is collected: nothing while off; of the sessions right in `places`, what was written from `since` on. */
const Config = dreamingPlugin.table("collect", {
	version: 1,
	columns: { key: str(), on: int(), since: int(), places: str() },
	key: ["key"],
});

const Queued = obj({
	key: str(),
	session: str(),
	conversation: str(),
	entry: int(),
	role: str(),
	person: str(),
	at: int(),
	text: str(),
});

export type Collect = { readonly on: boolean; readonly since: number; readonly places: readonly string[] };

export const DreamStore = dreamingPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		configure: method(obj({ on: int(), since: int(), places: arr(str()) })),
		config: method(obj({}), obj({ on: int(), since: int(), places: arr(str()) })),
		remember: method(obj({ session: str(), name: str(), parent: str() })),
		/** What `remember` noted of `session`, if anything. */
		recall: method(obj({ session: str() }), arr(obj({ name: str(), parent: str() }))),
		through: method(obj({ session: str(), conversation: str() }), int()),
		add: method(obj({ session: str(), conversation: str(), through: int(), messages: arr(QueuedMessage) })),
		/** The queued messages, oldest first. */
		queued: method(obj({}), arr(Queued)),
		count: method(obj({}), int()),
		/** Takes messages out of the queue: by key, a session's, or those written before `before`. */
		drop: method(obj({ keys: arr(str()), session: str(), before: int() })),
		/** Forgets a removed session altogether. */
		purge: method(obj({ session: str() })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DreamStore, (_params, self) => {
		const queue = self.table(Queue);
		const marks = self.table(Marks);
		const config = self.table(Config);
		const sessions = self.table(Sessions);
		const all = async <R>(rows: AsyncIterable<R>) => {
			const found: R[] = [];
			for await (const row of rows) found.push(row);
			return found;
		};
		const dropRows = async (tx: Tx, rows: AsyncIterable<{ readonly key: string }>) => {
			for (const row of await all(rows)) tx.delete(queue, { key: row.key });
		};
		return {
			configure: ({ on, since, places }, ctx) =>
				self.tx(async (tx) => {
					tx.put(config, { key: "", on, since, places: JSON.stringify(places) });
					return null;
				}, ctx),
			config: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(config, { key: "" });
					return row === undefined
						? { on: 0, since: 0, places: [] }
						: { on: row.on, since: row.since, places: JSON.parse(row.places) as string[] };
				}, ctx),
			remember: ({ session, name, parent }, ctx) =>
				self.tx(async (tx) => {
					tx.put(sessions, { session, name, parent });
					return null;
				}, ctx),
			recall: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(sessions, { session });
					return row === undefined ? [] : [{ name: row.name, parent: row.parent }];
				}, ctx),
			through: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => (await tx.get(marks, { key: `${session}/${conversation}` }))?.through ?? 0, ctx),
			add: ({ session, conversation, through, messages }, ctx) =>
				self.tx(async (tx) => {
					const key = `${session}/${conversation}`;
					const done = (await tx.get(marks, { key }))?.through ?? 0;
					for (const message of messages) {
						if (message.entry <= done) continue;
						tx.put(queue, { ...message, key: `${key}/${message.entry}`, session, conversation });
					}
					if (through > done) tx.put(marks, { key, session, through });
					return null;
				}, ctx),
			queued: (_args, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(queue, query(Queue)));
					return rows.sort((a, b) => a.at - b.at || a.entry - b.entry).map((row) => ({ ...row }));
				}, ctx),
			count: (_args, ctx) => self.tx(async (tx) => (await all(tx.rows(queue, query(Queue)))).length, ctx),
			drop: ({ keys, session, before }, ctx) =>
				self.tx(async (tx) => {
					for (const key of keys) tx.delete(queue, { key });
					if (session !== "") {
						await dropRows(
							tx,
							tx.rows(
								queue,
								query(Queue).where((row) => eq(row.session, session)),
							),
						);
					}
					if (before > 0) {
						await dropRows(
							tx,
							tx.rows(
								queue,
								query(Queue).where((row) => lt(row.at, before)),
							),
						);
					}
					return null;
				}, ctx),
			purge: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(sessions, { session });
					await dropRows(
						tx,
						tx.rows(
							queue,
							query(Queue).where((row) => eq(row.session, session)),
						),
					);
					const found = await all(
						tx.rows(
							marks,
							query(Marks).where((row) => eq(row.session, session)),
						),
					);
					for (const row of found) tx.delete(marks, { key: row.key });
					return null;
				}, ctx),
		};
	});
}
