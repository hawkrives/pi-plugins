// Saying an idea to an agent, without a page: who gets the chat's instructions, and what ending one does.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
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
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { IdeasKind } from "../contract.ts";

test("a chat's agent files the idea, and ending the chat archives its session", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-chat-")));
	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas"])), TEST_MODEL_PROVIDER];
	const t = await testServer({ plugins }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const ann = await owner(t, context);
		const thingOf = (kind: typeof IdeasKind | typeof TasksKind) =>
			asServer(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: kind.name })).thing;
				return until(seeded, (id) => id !== "", within("the thing", ctx));
			});
		const [tasksThing, ideasThing] = [await thingOf(TasksKind), await thingOf(IdeasKind)];
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const file = callAnswer("codemode", {
			code: 'return await tools.natsume__ideas__ideas__record({ title: "Dark mode", prompt: "Add it.", repos: [] })',
		});
		/** A model answering with `script`, which every session starts anew. */
		const modelOf = async (name: string, script: readonly string[]) => {
			const provider = await testModelProvider(t, { workspace: pi, by: ann, name, script }, context);
			return { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		};
		const model = await modelOf("Files", [file, "Filed."]);
		const other = await modelOf("Greets", ["Hello."]);
		const archived = (session: SessionId) =>
			asServer(async (ctx) => {
				const [row] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [session] }, ctx);
				return row?.archived;
			});

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const ideas = withTicks(
				await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
				"manage",
			)!;
			await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "t/{task}" }, ctx);
			/** Says `words` to `session`'s agent, waits for `answer`, and gives its whole transcript. */
			const say = async (session: SessionId, words: string, answer: string) => {
				const conversation = await conversationOf(session, ctx);
				await withTicks(conversation, "send")!.submit({ parts: [words], whenBusy: "steer", requestId: words }, ctx);
				const view = await until(
					withTicks(conversation, "read")!.view,
					(now) => JSON.stringify(now ?? "").includes(`"${answer}"`),
					within(answer, ctx),
				);
				return JSON.stringify(view);
			};

			const { session } = await ideas.chat({ model }, ctx);
			await until(ideas.chats, (chats) => chats.length === 1 && chats[0] === session, within("the chat", ctx));
			assert.match(await say(session, "A dark mode, please", "Filed."), /tells you an idea for later work/);
			const [idea] = await until(ideas.open, (rows) => rows.length === 1, within("the idea", ctx));
			assert.deepEqual([idea!.title, idea!.session, idea!.sources], ["Dark mode", session, []]);

			// Another session's agent isn't told to file what it is told.
			const task = await tasks.create({ name: "Other", prompt: "", sources: [], model: other }, ctx);
			assert.doesNotMatch(await say(task.session, "Hi", "Hello."), /tells you an idea for later work/);
			// Nor does ending a chat reach a session that is none.
			await ideas.endChat({ session: task.session }, ctx);
			assert.equal(await archived(task.session), false);

			await ideas.endChat({ session }, ctx);
			await until(ideas.chats, (chats) => chats.length === 0, within("no chat", ctx));
			assert.equal(await archived(session), true);
			assert.equal((await until(ideas.open, () => true, ctx)).length, 1);

			// One archived by hand leaves the list at the next chat.
			const { session: second } = await ideas.chat({ model }, ctx);
			await asServer(async (root) => (await import("../../shared/archive.ts")).archive(second, root));
			const { session: third } = await ideas.chat({ model }, ctx);
			await until(ideas.chats, (chats) => chats.length === 1 && chats[0] === third, within("the third", ctx));
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
