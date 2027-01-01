import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { modelStub } from "../../dreaming/test/stubs.ts";
import { asServer, stubProvider } from "../../dreaming/test/world.ts";
import { TasksKind } from "../contract.ts";
import { clone } from "./clones.ts";
import { installed } from "./installed.ts";

test("a task with no name is named from its prompt", { timeout: 180_000 }, async (run) => {
	// What the server says when a model gives no name: expected below, and nowhere else.
	const said = run.mock.method(console, "error", () => {});
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-title-")));
	const model = await modelStub(() => "Tidy the docs.");
	const t = await testServer({ plugins: await installed(dir, ["jj", "tasks"]) }, context);
	try {
		const api = clone(dir, "api");
		const ann = await owner(t, context);
		const thing = await asServer(t, async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		});
		const provider = await stubProvider(t, model.url);
		const titleModel = { provider, model: ids.model("stub-1"), thinking: "off" } as const;
		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			const folder = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder, bookmark: "task/{task}" }, ctx);
			const names = async (count: number) =>
				(await until(tasks.tasks, (now) => now.length === count, within("the task", ctx))).map(({ name, slug }) => [
					name,
					slug,
				]);

			// A model with its own configuration is asked through a task's session.
			await tasks.create({ name: "First", prompt: "", sources: [] }, ctx);
			const prompt = "Please tidy up the docs, they are a mess.";
			await tasks.create({ prompt, sources: [api], titleModel }, ctx);
			assert.deepEqual((await names(2))[1], ["Tidy the docs", "tidy-the-docs"]);
			assert.match(JSON.stringify(model.requests.at(-1)), /they are a mess/);

			// A name in use is numbered: nobody typed it, so nobody can be asked for another.
			await tasks.create({ prompt, sources: [api], titleModel }, ctx);
			assert.deepEqual((await names(3))[2], ["Tidy the docs 2", "tidy-the-docs-2"]);
			assert.ok(existsSync(join(folder, "tidy-the-docs-2/api")));
			assert.equal(said.mock.callCount(), 0);

			// With no model to ask, the prompt's first words name it.
			await tasks.create({ prompt: "Fix the login.\nIt loops.", sources: [] }, ctx);
			assert.deepEqual((await names(4))[3], ["Fix the login", "fix-the-login"]);
			const gone = { ...titleModel, model: ids.model("gone") };
			await tasks.create({ prompt: "Upgrade Node", sources: [], titleModel: gone }, ctx);
			assert.deepEqual((await names(5))[4], ["Upgrade Node", "upgrade-node"]);
			assert.deepEqual(
				said.mock.calls.map((call) => String(call.arguments[0])),
				["tasks: no title from the model"],
			);

			await assert.rejects(tasks.create({ prompt: " ", sources: [] }, ctx), /named from/);
		}, context);
	} finally {
		await t.close(context);
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
