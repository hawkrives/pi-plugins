// The requests a Pi recorded before they changed: a proposed task and an asked finish still reach the person.

import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { clone } from "./clones.ts";
import { installed } from "./installed.ts";
import { conversationOf } from "./sessions.ts";

/** Rewrites `file` by `changes`, each of which must apply; answers what puts it back. */
async function patched(file: string, changes: readonly (readonly [RegExp, string])[]) {
	const now = await readFile(file, "utf8");
	let then = now;
	for (const [from, to] of changes) {
		assert.match(then, from, file);
		then = then.replace(from, to);
	}
	await writeFile(file, then);
	return () => writeFile(file, now);
}

/** The requests as version 1 declared them, and a report as it made one. */
async function asVersion1(root: string) {
	// Only the requests: the tasks' own contract is what this test talks to.
	const contract = await patched(join(root, "tasks/contract.ts"), [
		[
			/(request\("start", \{)[\s\S]*?\n\tinput: StartInput,/,
			"$1\n\tversion: 1,\n\tinput: obj({ name: str({ min: 1, max: 200 }), prompt: str({ min: 1, max: 20_000 }), sources: Sources }),",
		],
		[
			/(request\("finish", \{)[\s\S]*?\n\tinput: obj\(\{ report: FinishReport \}\),/,
			'$1\n\tversion: 1,\n\tinput: obj({ report: obj({ repos: arr(obj({ name: str(), state: oneOf("clean", "unpushed", "conflicts", "untracked", "broken"), details: arr(str()) })), others: arr(str()) }) }),',
		],
		[/(request\("finish"[\s\S]*?)\n\tmigrate: \{[\s\S]*?\n\t\},/, "$1"],
	]);
	const worker = await patched(join(root, "tasks/worker.ts"), [
		[
			/known = await api\.memo<Look>\(LOOK, (await looked\(.*?\)), context\);/,
			`known = $1;
			const now = known.report;
			if (now !== undefined)
				known = { report: await api.memo<FinishReport>(REPORT, { others: now.others, repos: now.repos.map(({ name, state, details }) => ({ name, state, details })) }, context) };`,
		],
	]);
	return async () => {
		await contract();
		await worker();
	};
}

/** The next request `session` has the person asked. */
async function asked(ctx: Ctx<PiRoamPrincipal>, session: SessionId) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const row = (await inbox.actionablePage({ limit: 20 }, ctx)).rows.find((each) => each.workspace === session);
			if (row !== undefined) return row.request;
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}

const yes = async (ctx: Ctx<PiRoamPrincipal>, session: SessionId) =>
	(await ctx.get(Request, { request: await asked(ctx, session) })).answer!({ answer: { allow: true } }, ctx);

test(
	"propose and finish reach the person after an update from version 1, open or new",
	{
		timeout: 300_000,
	},
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-tasks-requests-")));
		const plugins = await installed(dir, ["jj", "tasks"]);
		const restore = await asVersion1(plugins[0]!);
		let t: TestServer = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
		try {
			const api = clone(dir, "api");
			const folder = join(dir, "tasks");
			const ann = await owner(t, context);
			const thing = await t.host.root(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
				return until(seeded, (id) => id !== "", within("the tasks", ctx));
			}, context);
			const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const asPerson = async (run: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>) =>
				(await t.client(ann, context)).root(run, context);
			const manage = async (ctx: Ctx<PiRoamPrincipal>) =>
				withTicks(await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never }), "manage")!;

			/** A task whose agent proposes the task `then`, and one whose agent asks to finish it. */
			const pair = async (ctx: Ctx<PiRoamPrincipal>, then: string) => {
				const tasks = await manage(ctx);
				const scripts = {
					[`Proposes ${then}`]: callAnswer("codemode", {
						code: `return await tools.natsume__tasks__tasks__start(${JSON.stringify({ name: then, prompt: "Go.", sources: [api] })})`,
					}),
					[`Finishes ${then}`]: callAnswer("codemode", {
						code: "return await tools.natsume__tasks__tasks__finish({})",
					}),
				};
				const made: SessionId[] = [];
				for (const [name, script] of Object.entries(scripts)) {
					const provider = await testModelProvider(
						t,
						{ workspace: pi, by: ann, script: [script, "Done."], name },
						context,
					);
					const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
					const { session } = await tasks.create({ name, prompt: "", sources: [api] }, ctx);
					const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
					await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
					made.push(session);
				}
				return made as [SessionId, SessionId];
			};
			/** Both yeses lead where they should. */
			const allowed = async (
				ctx: Ctx<PiRoamPrincipal>,
				[proposer, finisher]: [SessionId, SessionId],
				name: string,
			) => {
				const tasks = await manage(ctx);
				await yes(ctx, proposer);
				await until(tasks.tasks, (now) => now.some((task) => task.name === name), within(name, ctx));
				await yes(ctx, finisher);
				await until(tasks.tasks, (now) => !now.some((task) => task.session === finisher), within("finished", ctx));
			};

			let open: [SessionId, SessionId] | undefined;
			await asPerson(async (ctx) => {
				const tasks = await manage(ctx);
				await tasks.configure({ roots: [join(dir, "clones")], folder, bookmark: "task/{task}" }, ctx);
				open = await pair(ctx, "Before");
				await asked(ctx, open[0]);
				await asked(ctx, open[1]);
			});

			await restore();
			t = await t.restart(context);
			await asPerson(async (ctx) => {
				// Asked before the update, answered after it.
				await allowed(ctx, open!, "Before");
				await allowed(ctx, await pair(ctx, "After"), "After");
			});
			assert.ok(existsSync(join(folder, "after/api")));
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
