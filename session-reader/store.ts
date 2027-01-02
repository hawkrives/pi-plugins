// What a person's yes lets one session read of another. An ended or run-out yes is kept, so that it can't be acted on
// again.

import {
	arr,
	bool,
	eq,
	type FacetHost,
	int,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { sessionReaderPlugin } from "./plugin.ts";

const columns = {
	/** The session that reads. */
	session: str(),
	/** The session it reads. */
	target: str(),
	name: str(),
	/** The person who said yes. */
	by: str(),
	request: str(),
	/** `0`: until a person ends it. */
	until: int(),
	ended: bool(),
	/** When the yes was given: an older one never takes a newer one's place. */
	at: int(),
};

const Yeses = sessionReaderPlugin.table("yeses", { version: 1, columns, key: ["session", "target"] });

const Yes = obj(columns);

export const ReaderStore = sessionReaderPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		yeses: queries(Yes, { ofSession: obj({ session: str() }) }),
		get: method(obj({ session: str(), target: str() }), arr(Yes, { max: 1 })),
		/** Keeps the yes, unless the one kept for its two sessions is as new: acted on already, or given later. */
		keep: method(Yes),
		end: method(obj({ session: str(), target: str() })),
		/** Drops what names `session`, which is gone for good. */
		forget: method(obj({ session: str() })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ReaderStore, (_params, self) => {
		const yeses = self.table(Yeses);
		return {
			yeses: self.queries(
				yeses,
				{
					map: (row) => ({ ...row }),
					reads: ["session", "target", "name", "by", "request", "until", "ended", "at"],
				},
				{
					ofSession: ({ session }: { session: string }) => query(Yeses).where((row) => eq(row.session, session)),
				},
			),
			get: ({ session, target }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(yeses, { session, target });
					return found === undefined ? [] : [found];
				}, ctx),
			keep: (yes, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(yeses, { session: yes.session, target: yes.target });
					if (old === undefined || yes.at > old.at) tx.put(yeses, yes);
					return null;
				}, ctx),
			end: ({ session, target }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(yeses, { session, target })) !== undefined) {
						tx.update(yeses, { session, target }, { ended: true });
					}
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const gone = [];
					for await (const row of tx.rows(yeses, query(Yeses))) {
						if (row.session === session || row.target === session) gone.push(row);
					}
					for (const { session, target } of gone) tx.delete(yeses, { session, target });
					return null;
				}, ctx),
		};
	});
}
