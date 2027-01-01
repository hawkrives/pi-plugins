// What dreaming stores, for the upgrade check: its settings, what a night left, and a queue not yet read.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { DreamingKind, FIRST_SETTINGS } from "../contract.ts";
import { mementoStub, modelStub } from "./stubs.ts";
import { say, sessionIn, stubProvider } from "./world.ts";

/** Lets this seed's stand-ins be reached, whatever an earlier seed made of `fetch`. */
function reach(w: World, ...urls: readonly string[]): void {
	const before = globalThis.fetch;
	globalThis.fetch = (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		return (urls.some((each) => url.startsWith(each)) ? w.fetch : before)(input, init);
	};
}

async function write(w: World): Promise<void> {
	const memento = await mementoStub("t");
	const model = await modelStub((system) => {
		if (!system.includes("pick out facts") && !system.includes("propose changes")) return "Noted.";
		if (system.includes("pick out facts")) {
			return JSON.stringify({ facts: [{ fact: "Backups run at 02:00.", source: "S1", search: ["backup"] }] });
		}
		const change = {
			kind: "create",
			path: "/systems/backups.md",
			title: "Backups",
			description: "When backups run.",
			body: "Backups run nightly at 02:00.",
			facts: ["F1"],
		};
		return JSON.stringify({ changes: [change] });
	});
	reach(w, memento.url, model.url);
	try {
		const tokenFile = join(w.dir, "dreaming-token");
		await writeFile(tokenFile, "t");
		const provider = await stubProvider(w.server, model.url);
		const work = await sessionIn(w.server, w.person.person, "Dreamt", w.dir);
		const thing = await w.thing(DreamingKind.name);
		await w.as(async (ctx) => {
			const found = await ctx.get(DreamingKind.contract, { workspace: PI_WORKSPACE, thing });
			const manage = withTicks(found, "manage")!;
			await manage.configure(
				{
					...FIRST_SETTINGS,
					on: true,
					model: { provider, model: ids.model("stub-1"), thinking: "off" },
					places: [work.project],
					mementoUrl: memento.url,
					tokenFile,
				},
				ctx,
			);
			await say(ctx, work.session, provider, "Backups run nightly at 02:00.", "stub-1");
			await until(manage.board, (now) => now.queued >= 2, within("the queue", ctx));
			await manage.run({ preview: false }, ctx);
			const ran = await until(
				manage.board,
				(now) => now.nights.length === 1 && now.running === "",
				within("a night", ctx),
			);
			assert.equal(ran.nights[0]!.error, "");
			await say(ctx, work.session, provider, "Backups also run on Sundays.", "stub-1");
			await until(manage.board, (now) => now.queued >= 2, within("more to read", ctx));
			await manage.run({ preview: true }, ctx);
			await until(manage.board, (now) => now.preview !== null && now.running === "", within("a preview", ctx));
			await manage.review({ preview: false }, ctx);
			await until(manage.board, (now) => now.reviews.length === 1 && now.running === "", within("a review", ctx));
		});
	} finally {
		await memento.close();
		await model.close();
	}
}

async function check(w: World): Promise<void> {
	const thing = await w.thing(DreamingKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(DreamingKind.contract, { workspace: PI_WORKSPACE, thing });
		const manage = withTicks(found, "manage")!;
		const settings = await until(manage.settings, (now) => now.on, within("the stored settings", ctx));
		await manage.check({}, ctx);
		const board = await until(manage.board, (now) => now.queued >= 2, within("the stored queue", context));
		assert.equal(board.nights[0]!.proposals[0]!.path, "/systems/backups.md");
		// Main before 0.3.0 has no reviews: one more is there than was.
		await manage.review({ preview: false }, ctx);
		const more = board.reviews.length + 1;
		await until(manage.board, (now) => now.reviews.length === more && now.running === "", within("a review", ctx));
		// Turning it off reads and writes the settings, what is collected and the queue.
		await manage.configure({ ...settings, on: false }, ctx);
		await until(manage.board, (now) => now.queued === 0, within("an empty queue", ctx));
	});
}

export default { write, check } satisfies Seed;
