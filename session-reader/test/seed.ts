import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { ReaderStore } from "../store.ts";

/** Keeps a yes for `target`, after checking those for `before` are there. */
async function keep(w: World, before: readonly string[], target: string): Promise<void> {
	await w.server.host.root(async (ctx) => {
		const store = await ctx.get(ReaderStore, {});
		for (const each of before) {
			assert.equal((await store.get({ session: "seed", target: each }, ctx))[0]?.name, each);
		}
		await store.keep(
			{ session: "seed", target, name: target, by: "Ann", request: target, until: 0, ended: false, at: 1 },
			ctx,
		);
	}, BACKGROUND_CONTEXT);
}

export default {
	write: (w) => keep(w, [], "first"),
	check: (w) => keep(w, ["first"], "second"),
} satisfies Seed;
