// A Pi that had an older Tasks: what it recorded of the start request doesn't stop an agent proposing a task.

import { realpathSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { clone } from "./clones.ts";
import { installed } from "./installed.ts";
import { conversationOf } from "./sessions.ts";

const CURRENT = fileURLToPath(new URL("../", import.meta.url));
const OLD = fileURLToPath(new URL("./v0.5.0/", import.meta.url));

test("an agent proposes a task on a Pi that had 0.5.0", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-upgrade-")));
	const [pkg] = await installed(dir, ["jj", "tasks"]);
	/** Puts the code in `from` where the Pi loads Tasks from. */
	const install = async (from: string) => {
		await rm(join(pkg!, "tasks"), { recursive: true });
		await cp(from, join(pkg!, "tasks"), { recursive: true });
	};
	await install(OLD);
	let t = await testServer({ plugins: [pkg!, TEST_MODEL_PROVIDER] }, context);
	try {
		await install(CURRENT);
		t = await t.restart(context);
		const docs = clone(dir, "docs");
		const ann = await owner(t, context);
		const thing = await t.host.root(async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the tasks", ctx));
		}, context);
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const input = { name: "Tidy", prompt: "Tidy the docs.", sources: [docs] };
		const code = `return await tools.natsume__tasks__tasks__start(${JSON.stringify(input)})`;
		const script = [callAnswer("codemode", { code }), "Started."];
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			const session: SessionId = (await tasks.create({ name: "Fix", prompt: "", sources: [] }, ctx)).session;
			const send = withTicks(await conversationOf(session, ctx, model), "send")!;
			await send.submit({ parts: ["Propose it."], whenBusy: "followUp", requestId: "one" }, ctx);
			const request = await asked(ctx);
			await (await ctx.get(Request, { request })).answer!({ answer: { allow: true } }, ctx);
			await until(tasks.tasks, (now) => now.length === 2, within("the proposed task", ctx));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

/** The next request the person is asked, once it is there. */
async function asked(ctx: Ctx<PiRoamPrincipal>) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) return row.request;
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}
