import assert from "node:assert/strict";
import { join } from "node:path";
import { PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { TasksKind } from "../../tasks/contract.ts";
import { MrWatchKind } from "../contract.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone } from "./setup.ts";

const MR = { repo: "o/api", number: 1, branch: "task/watched", head: "" };

/** A task with a merge request, so that there is something to remember. */
async function write(w: World): Promise<void> {
	const forge = fakeForge(w.dir);
	forge.write([MR]);
	const source = forgeClone(w.dir, "github.com", "o/api");
	const [tasksThing, thing] = [await w.thing(TasksKind.name), await w.thing(MrWatchKind.name)];
	await w.as(async (ctx) => {
		const tasksFound = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing });
		const tasks = withTicks(tasksFound, "manage")!;
		const roots = [join(w.dir, "clones")];
		await tasks.configure({ roots, folder: join(w.dir, "tasks"), bookmark: "task/{task}" }, ctx);
		await tasks.create({ name: "Watched", prompt: "", sources: [source] }, ctx);
		const found = await ctx.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		// Versions before 0.5.0 have no settings.
		if (ref.settings !== undefined) await ref.configure({ commands: true, prefix: "/mosa" }, ctx);
		await ref.check({}, ctx);
		await until(ref.board, (board) => board.rows.length === 1, within("the watch", ctx));
	});
}

async function check(w: World): Promise<void> {
	const forge = fakeForge(w.dir);
	forge.write([{ ...MR, checks: "PENDING" }]);
	const thing = await w.thing(MrWatchKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		const board = await until(ref.board, (now) => now.rows.length === 1, within("the stored watch", ctx));
		assert.equal(board.rows[0]!.label, "o/api#1");
		if (ref.settings !== undefined) await ref.configure({ commands: false, prefix: "/mosa" }, ctx);
		// Reads and writes the memory.
		await ref.check({}, ctx);
	});
}

export default { write, check } satisfies Seed;
