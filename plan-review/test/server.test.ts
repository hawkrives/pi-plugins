// A plan goes from an agent to a person and back, twice, on a real server with a scripted model.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { owner, person, refused, TEST_MODEL_PROVIDER, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { PlanReview } from "../contract.ts";
import { reviewOf, reviewText } from "../review.ts";
import { FIRST, handOver, SECOND, sessionWith } from "./world.ts";

test("an agent hands over a plan, gets the review, and hands over a revision", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-plan-review-")));
	const server = await testServer(
		{ plugins: [...(await installed(dir, ["plan-review"])), TEST_MODEL_PROVIDER] },
		context,
	);
	try {
		const ann = await owner(server, context);
		const script = [handOver(FIRST), "Please review it.", handOver(SECOND), "Here it is again.", "On it."];
		const { session, asPerson, say } = await sessionWith(server, ann, dir, script);
		const transcript = async (ctx: Ctx<PiRoamPrincipal>, words: string) => {
			const { view } = withTicks(await conversationOf(session, ctx), "read")!;
			return JSON.stringify(
				await until(view, (now) => JSON.stringify(now ?? "").includes(words), within(words, ctx)),
			);
		};
		await say("Plan it.");
		await asPerson(async (ctx) => {
			const review = await ctx.get(PlanReview, { session });
			const inRound = async (round: number) =>
				(await until(review.plans, (plans) => plans[0]?.round === round, within(`round ${round}`, ctx)))[0]!;
			const first = await inRound(1);
			const { plan } = first;
			assert.deepEqual([first.name, first.since, first.verdict], ["Rotate the session tokens", 0, ""]);
			assert.equal(await review.text({ plan, round: 1 }, ctx), FIRST);

			const note = { plan, round: 1, words: "" };
			await review.add({ ...note, start: 8, end: 8, words: "the token itself", text: "Keep the hash" }, ctx);
			await review.add({ ...note, start: 11, end: 15, text: "Show the expiry" }, ctx);
			await review.add({ ...note, start: 9, end: 9, text: "Not this one" }, ctx);
			await refused(review.add({ ...note, start: 400, end: 401, text: "Nowhere" }, ctx), "invalid");
			const three = await until(review.notes, (notes) => notes.length === 3, within("the notes", ctx));
			await review.edit({ note: three[0]!.note, text: "Keep only the hash" }, ctx);
			await review.remove({ note: three[2]!.note }, ctx);
			const notes = await until(
				review.notes,
				(now) => now.length === 2 && now[0]!.text === "Keep only the hash",
				within("the changed notes", ctx),
			);
			assert.equal(notes[0]!.quote, "2. Store the token itself, for support");

			// Someone else on the session sees none of them, and a person outside sees nothing.
			const leo = await person(server, { name: "Leo", in: [session as never] }, context);
			await (await server.client(leo, context)).root(async (theirs) => {
				const other = await theirs.get(PlanReview, { session });
				assert.equal(other.plans.value.length, 1);
				assert.deepEqual(other.notes.value, []);
				await refused(other.edit({ note: notes[0]!.note, text: "Mine" }, theirs), "invalid");
			}, context);
			const eve = await person(server, { name: "Eve", in: [] }, context);
			await (await server.client(eve, context)).root(
				(theirs) => assert.rejects(theirs.get(PlanReview, { session })),
				context,
			);

			// Only what the person was shown is sent.
			const verdict = { verdict: "changes", whole: "Close." } as const;
			const seen = reviewText(reviewOf(first, { ...verdict, notes }));
			await refused(review.send({ plan, round: 1, ...verdict, seen: `${seen} ` }, ctx), "invalid");
			await review.send({ plan, round: 1, ...verdict, seen }, ctx);
			assert.match(await transcript(ctx, "<overall>Close."), /<text>Keep only the hash/);

			// The notes went with it, and the agent's answer to it is the next version.
			const second = await inRound(2);
			assert.deepEqual([second.plan, second.since, second.verdict], [plan, 1, ""]);
			assert.deepEqual(review.notes.value, []);
			assert.equal(await review.text({ plan, round: 2 }, ctx), SECOND);
			await refused(review.send({ plan, round: 1, ...verdict, seen }, ctx), "invalid");

			const approved = { verdict: "approved", whole: "" } as const;
			const go = reviewText(reviewOf(second, { ...approved, notes: [] }));
			await review.send({ plan, round: 2, ...approved, seen: go }, ctx);
			await transcript(ctx, "On it.");
			const [done] = await until(
				review.plans,
				(plans) => plans[0]?.verdict === "approved",
				within("the verdict", ctx),
			);
			assert.equal(done!.by, ann.name);
			await refused(review.send({ plan, round: 2, ...approved, seen: go }, ctx), "invalid");
			await refused(review.add({ plan, round: 2, start: 1, end: 1, words: "", text: "Late" }, ctx), "invalid");
		});
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
