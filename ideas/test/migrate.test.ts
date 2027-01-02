// The ideas version 1 stored, opened by this version.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type FacetHost,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ideasPlugin } from "../plugin.ts";
import { IdeasStore, RowsV1, serveStore } from "../store.ts";

/** Writes version 1's rows, through an object of the store's own name so that the table is the same one. */
const OldStore = ideasPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ idea: str(), revision: str() })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(RowsV1);
		return {
			put: ({ idea, revision }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, {
						idea,
						title: idea,
						key: idea,
						sources: [],
						text: "x",
						session: "s",
						by: "Fix login",
						createdAt: 1,
						revision: Number(revision),
						state: "open",
						endedAt: 0,
						task: "",
					});
					return null;
				}, ctx),
		};
	});
});

test("an idea changed before version 2 counts as edited by a person", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-ideas-migrate-"));
	const path = join(dir, "store.db");
	try {
		await on(path, oldFacet, async (host) => {
			const store = await host.get(OldStore, {}, context);
			await store.put({ idea: "untouched", revision: "1" }, context);
			await store.put({ idea: "changed", revision: "2" }, context);
		});
		const facet = defineFacet((host) => serveStore(host as FacetHost<PiRoamPrincipal>));
		await on(path, facet, async (host) => {
			const store = await host.get(IdeasStore, {}, context);
			assert.equal(await store.edited({ idea: "untouched" }, context), false);
			assert.equal(await store.edited({ idea: "changed" }, context), true);
			// Version 3: merged into nothing, and nobody's text but its author's.
			const [read] = await store.read({ idea: "untouched" }, context);
			assert.deepEqual([read!.into, read!.rewritten], ["", false]);
			// Version 4: nobody had claimed it.
			assert.deepEqual([read!.claim, read!.claimedBy], ["", ""]);
			// Version 5: all of it was of this machine, and nobody had said that it goes to another.
			assert.deepEqual([read!.away, read!.taskAway, read!.claimAway, read!.ticked], [false, false, false, false]);
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "ideas", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
