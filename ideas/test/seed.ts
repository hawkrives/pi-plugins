import assert from "node:assert/strict";
import { PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { IdeasKind } from "../contract.ts";

/** Adds an idea named `title`, after finding the ideas `before`. */
async function add(w: World, before: readonly string[], title: string): Promise<void> {
	const thing = await w.thing(IdeasKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		const stored = await until(ref.open, (rows) => rows.length === before.length, within("the stored ideas", ctx));
		assert.deepEqual(
			stored.map((row) => row.title),
			[...before],
		);
		await ref.add({ title, text: "Do it.", sources: [] }, ctx);
		const { session } = await ref.chat({}, ctx);
		await until(ref.chats, (chats) => chats[0] === session, within("the new chat", ctx));
		await until(ref.open, (rows) => rows.length === before.length + 1, within("the new idea", ctx));
	});
}

export default {
	write: (w) => add(w, [], "First"),
	check: (w) => add(w, ["First"], "Second"),
} satisfies Seed;
