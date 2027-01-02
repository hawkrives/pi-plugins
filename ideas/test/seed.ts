import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { IdeasReview } from "../contract.server.ts";
import { IdeasKind } from "../contract.ts";
import { IdeasStore } from "../store.ts";
import { IdeasSync } from "../sync.ts";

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

/** Syncs as main, with a machine that has an idea of its own, and then as one that connects elsewhere. */
async function sync(w: World, others: number): Promise<void> {
	await w.vault();
	await w.server.host.root(async (ctx) => {
		const [sync, store] = [await ctx.get(IdeasSync, {}), await ctx.get(IdeasStore, {})];
		const ticked = async () => (await store.known({}, ctx)).filter((idea) => idea.ticked).length;
		assert.equal(await ticked(), others);
		const { ideas } = await sync.would({ owners: ["github.com/ann"] }, ctx);
		await sync.share({ owners: ["github.com/ann"], seen: ideas.map(({ idea }) => idea) }, ctx);
		await sync.letIn({}, ctx);
		const idea = {
			idea: `other-${others}`,
			title: `Other ${others}`,
			text: "Do it.",
			repos: [],
			session: "",
			by: "Ann",
			recordedOn: "other" as const,
			createdAt: 1,
			state: "open" as const,
			endedAt: 0,
			task: "",
			taskOn: "main" as const,
			into: "",
			rewritten: false,
			edited: false,
			claim: "",
			claimedBy: "",
			claimOn: "main" as const,
		};
		const asked = { since: 0, run: "", changes: [idea], leaving: [], conflicts: [] };
		const { answered } = await sync.answer({ protocol: 1, name: "Other", asked }, ctx);
		assert.deepEqual(answered.refused, []);
		assert.equal(await ticked(), others + 1);
		// Put away, so that what the next one counts as open is as before.
		await store.end({ idea: idea.idea, as: "dropped" }, ctx);
		await sync.connect({ address: "http://127.0.0.1:9", token: `ideas-${"x".repeat(43)}` }, ctx);
	}, BACKGROUND_CONTEXT);
}

export default {
	write: async (w) => {
		await add(w, [], "First");
		await sync(w, 0);
	},
	check: async (w) => {
		await add(w, ["First"], "Second");
		await sync(w, (await synced(w)) ? 1 : 0);
	},
} satisfies Seed;

/** Whether `write` synced: it does since version 0.10.0. */
const synced = (w: World) =>
	w.server.host.root(
		async (ctx) => (await (await ctx.get(IdeasStore, {})).known({}, ctx)).some(({ ticked }) => ticked),
		BACKGROUND_CONTEXT,
	);
