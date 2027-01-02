import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { TasksKind } from "../../tasks/contract.ts";
import { clone, sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { IdeasKind } from "../contract.ts";

test("agents record ideas, and only a person starts one", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-")));
	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas"])), TEST_MODEL_PROVIDER];
	const t = await testServer({ plugins }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
		const ann = await owner(t, context);
		const thingOf = (kind: typeof IdeasKind | typeof TasksKind) =>
			asServer(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: kind.name })).thing;
				return until(seeded, (id) => id !== "", within("the thing", ctx));
			});
		const [tasksThing, ideasThing] = [await thingOf(TasksKind), await thingOf(IdeasKind)];

		const record = (title: string, more: object = {}) => {
			const input = JSON.stringify({ title, prompt: `Do: ${title}.`, ...more });
			return callAnswer("codemode", { code: `return await tools.natsume__ideas__ideas__record(${input})` });
		};
		const list = (args: object) =>
			callAnswer("codemode", {
				code: `return await tools.natsume__ideas__ideas__list(${JSON.stringify(args)})`,
			});
		const script = [
			record("Retry the fetch"),
			"Recorded.",
			record("retry, the FETCH!"),
			"Refused.",
			list({}),
			"Listed.",
			record("Retry the fetch"),
			"Refused.",
			record("Retry the fetch", { repos: ["web"] }),
			"Refused.",
			record("Retry the fetch"),
			"Recorded.",
			callAnswer("codemode", {
				code: `const made = [];
					for (let i = 0; i < 16; i++) {
						try { await tools.natsume__ideas__ideas__record({ title: "Extra " + i, prompt: "x", repos: [] }); made.push(i); }
						catch (error) { made.push(String(error.message ?? error)); }
					}
					return made;`,
			}),
			"Filled.",
			callAnswer("codemode", {
				code: 'return "tools:" + Object.keys(tools).filter((name) => name.startsWith("natsume__ideas")).sort().join()',
			}),
			"Looked.",
		];
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const ideas = withTicks(
				await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
				"manage",
			)!;
			const root = join(dir, "tasks");
			await tasks.configure({ roots: [join(dir, "clones")], folder: root, bookmark: "ann/{task}" }, ctx);
			const open = async (ready: (titles: string[]) => boolean) =>
				until(ideas.open, (rows) => ready(rows.map((row) => row.title)), within("the ideas", ctx));

			// A session in a task, whose agent records for the task's clone.
			const { session } = await tasks.create({ name: "Fix login", prompt: "", sources: [api] }, ctx);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const conversation = await conversationOf(session, ctx, model);
			const feed = withTicks(conversation, "send")!;
			const transcript = withTicks(await conversationOf(session, ctx), "read")!;
			let turn = 0;
			/** Sends the agent one input and waits for its closing words; answers the transcript. */
			const say = async (last: string, times: number) => {
				await feed.submit({ parts: ["Go."], whenBusy: "followUp", requestId: `turn-${turn++}` }, ctx);
				const view = await until(
					transcript.view,
					(now) => JSON.stringify(now ?? "").split(`"${last}"`).length > times,
					within(`"${last}"`, ctx),
				);
				return JSON.stringify(view);
			};

			await say("Recorded.", 1);
			const [first] = (await open((titles) => titles.length === 1)).slice();
			assert.deepEqual([first!.title, first!.sources, first!.session], ["Retry the fetch", [api], session]);
			assert.match(await say("Refused.", 1), /open idea has this title/);
			assert.match(await say("Listed.", 1), /\\?"title\\?":\\?"Retry the fetch/);

			// A change since the person read it starts nothing.
			await ideas.edit(
				{ idea: first!.idea, revision: 1, title: "Retry the fetch", text: "Retry it thrice.", sources: [api] },
				ctx,
			);
			await assert.rejects(ideas.start({ idea: first!.idea, revision: 1 }, ctx), /changed/);
			assert.ok(!existsSync(join(root, "retry-the-fetch")));

			// Dropped, an agent can't record it again, under any clone.
			await ideas.drop({ idea: first!.idea }, ctx);
			assert.match(await say("Refused.", 2), /dropped an idea with this title/);
			await assert.rejects(ideas.start({ idea: first!.idea, revision: 3 }, ctx), /isn't open/);
			await say("Refused.", 3);
			// Marked as done, the title is free again: the agent records it, and a started or done idea isn't dropped.
			await ideas.markDone({ idea: first!.idea }, ctx);
			await ideas.drop({ idea: first!.idea }, ctx);
			await say("Recorded.", 2);
			const again = (await open((titles) => titles.length === 1))[0]!;
			await assert.rejects(ideas.restore({ idea: first!.idea }, ctx), /title already/);
			await ideas.markDone({ idea: again.idea }, ctx);
			await open((titles) => titles.length === 0);
			await ideas.restore({ idea: first!.idea }, ctx);
			await open((titles) => titles.includes("Retry the fetch"));

			// Fifteen open ideas from one session, the restored one among them.
			await say("Filled.", 1);
			const filled = await open((titles) => titles.length === 15);
			assert.equal(filled.filter((row) => row.title.startsWith("Extra")).length, 14);
			// No tool starts or drops one.
			assert.match(
				await say("Looked.", 1),
				/tools:natsume__ideas__ideas__claim,natsume__ideas__ideas__drop,natsume__ideas__ideas__edit,natsume__ideas__ideas__get,natsume__ideas__ideas__list,natsume__ideas__ideas__record,natsume__ideas__ideas__release\\?"/,
			);
			// The person has no limit.
			await ideas.add({ title: "Mine", text: "Write the docs.", sources: [] }, ctx);
			await assert.rejects(ideas.add({ title: "mine!", text: "x", sources: [] }, ctx), /title already/);
			await assert.rejects(
				ideas.add({ title: "Elsewhere", text: "x", sources: [join(dir, "nowhere")] }, ctx),
				/no repository/,
			);

			// A start that fails keeps the idea.
			const blocker = (await ideas.add({ title: "Fix login", text: "x", sources: [web] }, ctx)).idea;
			await assert.rejects(ideas.start({ idea: blocker, revision: 1 }, ctx), /exists already/);
			await open((titles) => titles.includes("Fix login"));

			// Two taps make one task, and the idea leaves the list once it is there.
			const revision = (await open(() => true)).find((row) => row.idea === first!.idea)!.revision;
			const taps = await Promise.allSettled([
				ideas.start({ idea: first!.idea, revision }, ctx),
				ideas.start({ idea: first!.idea, revision }, ctx),
			]);
			assert.deepEqual(taps.map((tap) => tap.status).sort(), ["fulfilled", "rejected"]);
			const made = taps.find((tap) => tap.status === "fulfilled") as PromiseFulfilledResult<{
				session: SessionId;
			}>;
			await open((titles) => !titles.includes("Retry the fetch"));
			const ended = await until(ideas.ended, (rows) => rows.length === 2, within("the archive", ctx));
			assert.deepEqual([ended[0]!.state, ended[0]!.task], ["started", made.value.session]);
			assert.ok(existsSync(join(root, "retry-the-fetch/api/AGENTS.md")));
			const started = withTicks(await conversationOf(made.value.session, ctx), "read")!;
			const words = JSON.stringify(
				await until(
					started.view,
					(view) => JSON.stringify(view ?? "").includes("Retry it thrice."),
					within("the prompt", ctx),
				),
			);
			assert.match(words, /began as an idea that the agent of session \\+"Fix login\\+" recorded on/);

			// Without a clone: a task with none, and no line about agents for the person's own.
			const mine = (await open(() => true)).find((row) => row.title === "Mine")!;
			const none = await ideas.start({ idea: mine.idea, revision: mine.revision }, ctx);
			const marker = JSON.parse(readFileSync(join(root, "mine/.pi-task.json"), "utf8"));
			assert.deepEqual(marker, { task: "Mine", repos: [] });
			assert.deepEqual(await tasks.report({ session: none.session }, ctx), { repos: [], others: [] });
			const vcs = await ctx.get(Vcs, { session: none.session });
			const device = await asServer(async (server) => {
				const one = (await server.get(OneThing, { kind: ThisDevice.name })).thing;
				return until(one, (id) => id !== "", within("this device", server));
			});
			const read = await vcs.stack({ at: { machine: device as never, folder: join(root, "mine") } }, ctx);
			assert.ok(read.kind === "repository" && read.stack.revisions.length === 0, "an empty review, not an error");
			await tasks.finish({ session: none.session, accepted: [] }, ctx);

			// The task is made though the caller has gone.
			const gone = (await ideas.add({ title: "Gone away", text: "x", sources: [web] }, ctx)).idea;
			const other = await t.client(ann, context);
			const call = other.root(async (away) => {
				const held = withTicks(
					await away.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
					"manage",
				)!;
				await held.start({ idea: gone, revision: 1 }, away);
			}, context);
			call.catch(() => undefined);
			await until(tasks.tasks, (now) => now.some((task) => task.slug === "gone-away"), within("the task", ctx));
			await other.close(context);
			await open((titles) => !titles.includes("Gone away"));
			assert.doesNotMatch(sh(web, "jj", "workspace", "list"), /fix-login/);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});

/** `session`'s main conversation as the person holds it, its agent on `model` when given. */
async function conversationOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>, model?: ModelChoice) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	if (model !== undefined) await withTicks(agent, "configure")!.setModel({ model }, ctx);
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
