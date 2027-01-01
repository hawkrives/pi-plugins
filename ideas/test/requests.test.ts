// Upgrades of the drop request: one asked by version 1, which only dropped, is answered after the update.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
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
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { IdeasKind } from "../contract.ts";
import { asked } from "./asked.ts";

/** Makes the installed code declare and ask as version 1 did; answers what puts it back. */
async function asVersion1(root: string) {
	const undo: (() => Promise<void>)[] = [];
	const patch = async (name: string, changes: readonly (readonly [RegExp, string])[]) => {
		const file = join(root, "ideas", name);
		const now = await readFile(file, "utf8");
		let then = now;
		for (const [from, to] of changes) {
			assert.match(then, from, file);
			then = then.replace(from, to);
		}
		await writeFile(file, then);
		undo.push(() => writeFile(file, now));
	};
	// Only the request: the ideas' own contract is what this test talks to.
	await patch("contract.ts", [
		[
			/(request\("drop", \{\n\tversion: )2,\n\tmigrate: \{[\s\S]*?\n\t\},\n\tinput: DropInput,/,
			"$11,\n\tinput: obj({ why: Why, ideas: DropInput.properties.ideas as never }),",
		],
	]);
	await patch("worker.ts", [
		[
			/prepare: \(granted, args, ctx\) => granted\.previewDrop\((.*), ctx\),/,
			"prepare: async (granted, args, ctx) => { const { as: _, ...old } = await granted.previewDrop($1, ctx); return old as never; },",
		],
	]);
	return async () => {
		for (const each of undo) await each();
	};
}

test(
	"a drop asked before the update is answered after it, and a new one can be asked",
	{ timeout: 180_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-requests-")));
		const plugins = await installed(dir, ["jj", "tasks", "ideas"]);
		const restore = await asVersion1(plugins[0]!);
		let t = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
		try {
			const ann = await owner(t, context);
			const thingOf = (name: string) =>
				t.host.root(async (ctx) => {
					const seeded = (await ctx.get(OneThing, { kind: name as never })).thing;
					return until(seeded, (id) => id !== "", within("the thing", ctx));
				}, context);
			const [tasksThing, ideasThing] = [await thingOf(TasksKind.name), await thingOf(IdeasKind.name)];
			const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const asPerson = async (run: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>) =>
				(await t.client(ann, context)).root(run, context);
			const ideasOf = async (ctx: Ctx<PiRoamPrincipal>) =>
				withTicks(
					await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
					"manage",
				)!;
			/** Has an agent of its own ask to end the one open idea, as `as`. */
			const ask = async (ctx: Ctx<PiRoamPrincipal>, as: "dropped" | "done") => {
				const script = callAnswer("codemode", {
					code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
					const open = ideas.filter((each) => each.state === "open").map((each) => each.idea);
					return await tools.natsume__ideas__ideas__drop({ ideas: open, as: "${as}", why: "Done already." });`,
				});
				const provider = await testModelProvider(
					t,
					{ workspace: pi, by: ann, script: [script, "Done."], name: as },
					context,
				);
				const tasks = withTicks(
					await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
					"manage",
				)!;
				await tasks.configure({ roots: [dir], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
				const { session } = await tasks.create({ name: `Ends as ${as}`, prompt: "", sources: [] }, ctx);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
				await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
			};
			const yes = async (ctx: Ctx<PiRoamPrincipal>) =>
				(await ctx.get(Request, { request: await asked(ctx) })).answer!({ answer: { allow: true } }, ctx);
			const ended = async (ctx: Ctx<PiRoamPrincipal>, count: number) =>
				(
					await until((await ideasOf(ctx)).ended, (rows) => rows.length === count, within(`${count} ended`, ctx))
				).map(({ title, state }) => `${title} ${state}`);

			await asPerson(async (ctx) => {
				await (await ideasOf(ctx)).add({ title: "One", text: "First.", sources: [] }, ctx);
				await ask(ctx, "dropped");
				await asked(ctx);
			});
			await restore();
			t = await t.restart(context);
			await asPerson(async (ctx) => {
				await yes(ctx);
				assert.deepEqual(await ended(ctx, 1), ["One dropped"]);
				await (await ideasOf(ctx)).add({ title: "Two", text: "Second.", sources: [] }, ctx);
				await ask(ctx, "done");
				await yes(ctx);
				assert.deepEqual((await ended(ctx, 2)).sort(), ["One dropped", "Two done"]);
			});
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
