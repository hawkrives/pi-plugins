import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { IdeasReview } from "../contract.server.ts";
import { IdeasKind } from "../contract.ts";
import { IdeasStore } from "../store.ts";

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
	// Something suggested of each open idea that nothing is suggested of.
	await w.server.host.root(async (ctx) => {
		const review = await ctx.get(IdeasReview, {});
		const waits = await review.suggested({}, ctx);
		const suggestions = (await review.ideas({ since: 0 }, ctx))
			.filter(({ idea }) => !waits.includes(idea))
			.map(({ idea, revision }) => ({
				kind: "done" as const,
				ideas: [{ idea, revision }],
				keep: "",
				title: "",
				text: "",
				why: "It is there.",
				evidence: [{ part: "Do it", source: "/a", path: "a.ts", quote: "done" }],
				mark: idea,
			}));
		for (const { refused } of await review.suggest({ suggestions, dry: false }, ctx)) assert.equal(refused, "");
		// Claimed as an agent's session would, and left so.
		const store = await ctx.get(IdeasStore, {});
		const [unclaimed] = (await review.ideas({ since: 0 }, ctx)).filter(({ claim }) => claim === "");
		await store.claim({ idea: unclaimed!.idea, session: "seed", name: "Seed" }, ctx);
		const asked = (await review.asked({}, ctx)).map(({ idea }) => idea);
		for (const { idea, revision } of await review.ideas({ since: 0 }, ctx)) {
			if (asked.includes(idea)) continue;
			const questions = [{ question: "What for?", options: ["Speed"] }];
			assert.equal((await review.ask({ idea, revision, questions }, ctx)).refused, "");
		}
	}, BACKGROUND_CONTEXT);
	await w.as(async (ctx) => {
		const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		await until(ref.suggestions, (rows) => rows.length === before.length + 1, within("the suggestions", ctx));
		await until(ref.questions, (rows) => rows.length === before.length + 1, within("the questions", ctx));
	});
}

export default {
	write: (w) => add(w, [], "First"),
	check: (w) => add(w, ["First"], "Second"),
} satisfies Seed;
