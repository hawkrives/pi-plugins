// What the plugin stores, for the upgrade check and the preview: a plan in its third version, with a comment that moved
// along and one whose text is gone.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { sessionIn } from "../../dreaming/test/world.ts";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { PlanStore } from "../store.ts";
import { FIRST, SECOND } from "./world.ts";

const PLAN = "seeded-plan";
const NAME = "Rotate the session tokens";
const THIRD = SECOND.replace("nobody can end one", "nobody can see or end one");
/** Where the session's id is kept for the other half. */
const kept = (w: World) => join(w.dir, "plan-review-session");

const inStore = (
	w: World,
	use: (store: Awaited<ReturnType<typeof storeOf>>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
) => w.server.host.root(async (ctx) => use(await storeOf(ctx), ctx), context);
const storeOf = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(PlanStore, {});

export default {
	async write(w: World) {
		const { session } = await sessionIn(w.server, w.person.person, "Plan", w.dir);
		await writeFile(kept(w), session);
		await inStore(w, async (store, ctx) => {
			const at = { session, plan: PLAN };
			const note = { ...at, person: w.person.person, words: "", round: 2 };
			await store.submit({ ...at, name: NAME, text: FIRST }, ctx);
			await store.settle({ ...at, round: 1, verdict: "changes", by: w.person.name, notes: [] }, ctx);
			await store.submit({ ...at, name: NAME, text: `${SECOND}\nAsk the team.\n` }, ctx);
			await store.add({ ...note, start: 8, end: 8, text: "Which hash?" }, ctx);
			await store.add({ ...note, start: 18, end: 18, text: "Who exactly?" }, ctx);
			await store.submit({ ...at, name: NAME, text: THIRD }, ctx);
			await store.submit(
				{ ...at, plan: "other-plan", name: "Move the backups", text: "# Move the backups\n\n- Copy them\n" },
				ctx,
			);
		});
	},
	async check(w: World) {
		const session = await readFile(kept(w), "utf8");
		await inStore(w, async (store, ctx) => {
			const at = { session, plan: PLAN, person: w.person.person };
			const { plan, notes } = await store.read(at, ctx);
			assert.deepEqual([plan.name, plan.round, plan.since, plan.verdict], [NAME, 3, 1, ""]);
			assert.deepEqual(
				notes.map(({ round, start, quote, text }) => [round, start, quote, text]),
				[
					[3, 8, "2. Store the hash of the token, never the token itself", "Which hash?"],
					[2, 18, "Ask the team.", "Who exactly?"],
				],
			);
			assert.equal(await store.text({ session, plan: PLAN, round: 1 }, ctx), FIRST);
			await store.edit({ session, person: at.person, note: notes[0]!.note, text: "Which one?" }, ctx);
			const sent = { session, plan: PLAN, round: 3, by: w.person.name, notes: notes.map(({ note }) => note) };
			await store.settle({ ...sent, verdict: "approved" }, ctx);
			assert.deepEqual((await store.read(at, ctx)).notes, []);
			assert.equal((await store.submit({ session, plan: PLAN, name: NAME, text: FIRST }, ctx)).round, 4);
		});
	},
} satisfies Seed;
