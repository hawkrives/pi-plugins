// A task started from a pull request hears of it, with nothing to search for and nothing asked.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { push } from "../../tasks/test/branches.ts";
import { installed } from "../../tasks/test/installed.ts";
import { MrWatchKind } from "../contract.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone } from "./setup.ts";

const URL = "https://github.com/o/api/pull/7";

test("watches the request a task was started from", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-watch-from-")));
	const forge = fakeForge(dir);
	process.env.PI_MR_WATCH_TIME_SCALE = "0.02";
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks", "mr-watch"]) }, context);
	try {
		const api = forgeClone(dir, "github.com", "o/api");
		push(dir, "api", "feat", "feat");
		forge.write([{ repo: "o/api", number: 7, branch: "feat", head: "0".repeat(40) }]);
		const ann = await owner(t, context);
		const seeded = (name: KindName) =>
			t.host.root(async (ctx) => {
				const thing = (await ctx.get(OneThing, { kind: name })).thing;
				return until(thing, (id) => id !== "", within(name, ctx));
			}, context);
		const [tasksThing, watchThing] = [await seeded(TasksKind.name), await seeded(MrWatchKind.name)];
		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const watch = withTicks(
				await ctx.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing: watchThing as never }),
				"manage",
			)!;
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			const from = [{ source: api, branch: "feat", carryOn: false, url: URL }];
			const review = async (name: string) =>
				(await tasks.create({ name, prompt: "", sources: [], from }, ctx)).session;
			const first = await review("First");
			const rows = (count: number) =>
				until(watch.board, (board) => board.rows.length === count, within(`${count} watches`, ctx));
			await rows(1);
			const second = await review("Second");
			const board = await rows(2);
			const of = (session: string) => board.rows.find((row) => row.session === session)!;
			assert.equal(of(first).url, URL);
			assert.notEqual(of(first).untilMerged, true, "the first hears all of it");
			assert.equal(of(second).untilMerged, true, "the next only waits for it to end");
			assert.deepEqual(board.problems, [], "a review has no branch to search for");

			// Stopped by hand, it stays stopped.
			await watch.stopFor({ session: first as never, url: URL }, ctx);
			await new Promise((wake) => setTimeout(wake, 4000));
			await watch.check({}, ctx);
			assert.ok(!watch.board.value!.rows.some((row) => row.session === first));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
