// The tasks a Pi stored before workers, opened by this version.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { clone } from "./clones.ts";
import { installed } from "./installed.ts";

/** Version 1's record, as it was declared. */
const VERSION_1 = `const TasksValue = tasksPlugin.thingValue(TasksKind, "list", {
	version: 1,
	schema: arr(obj({ session: str(), name: str({ max: 200 }), slug: str({ max: 60 }), folder: str({ min: 1, max: 4096 }), repos: arr(Repo, { max: 20 }) })),
	empty: [],
});`;

async function managed<T>(t: TestServer, run: (tasks: Awaited<ReturnType<typeof held>>, ctx: never) => Promise<T>) {
	const ann = await owner(t, context);
	const thing = await t.host.root(async (ctx) => {
		const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
		return until(seeded, (id) => id !== "", within("the tasks", ctx));
	}, context);
	let result: T | undefined;
	await (await t.client(ann, context)).root(async (ctx) => {
		result = await run(await held(thing, ctx), ctx as never);
	}, context);
	return result as T;
}

async function held(thing: string, ctx: Parameters<Parameters<TestServer["host"]["root"]>[0]>[0]) {
	const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
	return withTicks(found, "manage")!;
}

test("reads the tasks version 1 stored", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-migrate-")));
	const plugins = await installed(dir, ["jj", "tasks"]);
	const file = join(plugins[0]!, "tasks/server.ts");
	const now = await readFile(file, "utf8");
	const declared = /const TasksValue = [\s\S]*?\n\}\);/;
	assert.match(now, declared);
	const then = `import { obj } from "@earendil-works/pi-roam/v1";\nimport { TaskRepo as Repo } from "./contract.ts";\n${now.replace(declared, VERSION_1)}`;
	await writeFile(file, then);
	let t = await testServer({ plugins }, context);
	try {
		const api = clone(dir, "api");
		const session = await managed(t, async (tasks, ctx) => {
			const settings = { roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" };
			await tasks.configure(settings, ctx);
			return (await tasks.create({ name: "Before", prompt: "", sources: [api] }, ctx)).session;
		});
		await writeFile(file, now);
		t = await t.restart(context);
		await managed(t, async (tasks, ctx) => {
			const [task] = await until(tasks.tasks, (list) => list.length === 1, within("the stored task", ctx));
			assert.deepEqual([task!.session, task!.slug, task!.coordinator], [session, "before", undefined]);
			await tasks.finish({ session, accepted: [] }, ctx);
		});
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
