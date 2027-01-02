import assert from "node:assert/strict";
import { PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { AutocompactDefaultsKind } from "../contract.ts";

/** Sets the window to `next`, after checking it was `before`, and turns the compaction of idle conversations on. */
async function set(w: World, before: number | undefined, next: number): Promise<void> {
	const thing = await w.thing(AutocompactDefaultsKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(AutocompactDefaultsKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "configure")!;
		await until(ref.defaults, (now) => now.window === before, within("the stored window", ctx));
		await ref.setDefaults({ enabled: true, window: next }, ctx);
		const now = await until(ref.defaults, (d) => d.window === next, within("the new window", ctx));
		assert.equal(now.enabled, true);
		await ref.setIdle({ compact: true }, ctx);
		await until(ref.idle, ({ compact }) => compact, within("the idle setting", ctx));
	});
}

export default {
	write: (w) => set(w, undefined, 200_000),
	check: (w) => set(w, 200_000, 300_000),
} satisfies Seed;
