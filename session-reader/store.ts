// What a person's yes lets one session read of another. An ended or run-out yes is kept, so that it can't be acted on
// again.

import {
	arr,
	bool,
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
};

const Yeses = sessionReaderPlugin.table("yeses", { version: 1, columns, key: ["session", "target"] });

const Yes = obj(columns);

export const ReaderStore = sessionReaderPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		yeses: queries(Yes, { all: obj({}) }),
		get: method(obj({ session: str(), target: str() }), arr(Yes, { max: 1 })),
		/** Keeps the yes, unless its request was kept already. */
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
			// Read whole and filtered by the reader: a Pi has few.
			yeses: self.queries(
				yeses,
				{
					map: (row) => ({ ...row }),
					reads: ["session", "target", "name", "by", "request", "until", "ended"],
				},
				{ all: (_args: Record<never, never>) => query(Yeses) },
			),
			get: ({ session, target }, ctx) =>
				self.tx(async (tx) => {
					const found = await tx.get(yeses, { session, target });
					return found === undefined ? [] : [found];
				}, ctx),
			keep: (yes, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(yeses, { session: yes.session, target: yes.target });
					if (old?.request !== yes.request) tx.put(yeses, yes);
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
