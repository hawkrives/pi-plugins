// A task with a user of its own reads no other session: the reader is hidden there, as anything a person hasn't
// enabled, and the server refuses it also once they have. A server of its own, with stand-ins for the task's user.

import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { clone } from "../../tasks/test/clones.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { codingTools, units } from "../../tasks/test/units.ts";
import { ReaderKind } from "../contract.ts";
import { readCall, world } from "./world.ts";

test("a task with a user of its own reads no other session", { timeout: 180_000 }, async () => {
	let restore = () => {};
	const w = await world(async (dir) => {
		restore = (await units(dir)).restore;
	});
	try {
		await codingTools(w.t);
		const target = await w.session("Other", ["OTHER-DONE"]);
		await w.send(target, "OTHER-PROMPT");
		await w.answered(target, "OTHER-DONE");
		const thing = await w.asServer(async (ctx) => {
			const found = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(found, (id) => id !== "", within("the tasks", ctx));
		});
		const script = [readCall(target), "Step 0.", readCall(target), "Step 1."];
		const provider = await testModelProvider(w.t, { workspace: w.pi, by: w.ann, script, name: "own" }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		await (await w.t.client(w.ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			await tasks.configure({ roots: [w.dir], folder: `${w.dir}/tasks`, bookmark: "ann/{task}" }, ctx);
			const repo = clone(w.dir, "api");
			const { session } = await tasks.create({ name: "Apart", prompt: "", sources: [repo], ownUser: true }, ctx);
			await conversationOf(session, ctx, model);

			await w.send(session, "Go.");
			await w.answered(session, "Step 0.");
			const blocked = (why: string) => ({ refused: `Tool call blocked: session-reader: ${why}` });
			const hidden = blocked("reading other sessions is disabled here");
			assert.deepEqual(await w.results(session), [hidden]);

			// A person enables it in the session's Settings: the server still refuses.
			const reader = await w.asServer(async (ctx) => {
				const found = (await ctx.get(OneThing, { kind: ReaderKind.name })).thing;
				return until(found, (id) => id !== "", within("the reader", ctx));
			});
			const place = await ctx.get(Workspace, { workspace: session });
			await withTicks(place, "hide")!.hideThing({ thing: reader as never, shown: true }, ctx);
			await w.send(session, "Read it.");
			await w.answered(session, "Step 1.");
			assert.deepEqual(await w.results(session), [
				hidden,
				blocked("a task with a user of its own reads no other session"),
			]);
		}, context);
	} finally {
		await w.stop(restore);
	}
});
