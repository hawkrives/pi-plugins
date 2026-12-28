import assert from "node:assert/strict";
import { join } from "node:path";
import { PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { TasksKind } from "../contract.ts";
import { clone } from "./clones.ts";

/** Makes a task named `name` on `source`, after finding the tasks `before`. */
async function make(w: World, before: readonly string[], name: string, source: string): Promise<void> {
	const thing = await w.thing(TasksKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		const folder = join(w.dir, "tasks");
		await ref.configure({ roots: [join(w.dir, "clones")], folder, bookmark: "task/{task}" }, ctx);
		const stored = await until(
			ref.tasks,
			(tasks) => before.every((each) => tasks.some((task) => task.name === each)),
			within("the stored tasks", ctx),
		);
		await ref.create({ name, prompt: "", sources: [source] }, ctx);
		const now = await until(ref.tasks, (t) => t.length === stored.length + 1, within("the new task", ctx));
		for (const task of now) {
			const { repos } = await ref.report({ session: task.session }, ctx);
			assert.ok(
				repos.every((repo) => repo.state !== "broken"),
				`${task.name}: ${JSON.stringify(repos)}`,
			);
		}
	});
}

export default {
	write: (w) => make(w, [], "Seeded", clone(w.dir, "seeded")),
	check: (w) => make(w, ["Seeded"], "Later", join(w.dir, "clones", "seeded")),
} satisfies Seed;
