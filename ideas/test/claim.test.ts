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
import { archive } from "../../shared/archive.ts";
import { TasksKind } from "../../tasks/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { IdeasKind } from "../contract.ts";

/** A script whose nth turn does `acts[n]` on the idea titled "Theirs", and answers what came of it. */
const scripted = (acts: readonly ("claim" | "release")[]) =>
	acts.flatMap((act, n) => [
		callAnswer("codemode", {
			code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
				const { idea } = ideas.find((each) => each.title === "Theirs");
				let came = "done";
				try {
					await tools.natsume__ideas__ideas__${act}({ idea });
				} catch (error) {
					came = String(error.message ?? error);
				}
				const now = await tools.natsume__ideas__ideas__get({ idea });
				const listed = (await tools.natsume__ideas__ideas__list({ repos: [] })).ideas.find((each) => each.idea === idea);
				return "Came ${n}: " + came + " | get=" + now.claimedBy + " | list=" + listed.claimedBy;`,
		}),
		`Step ${n}.`,
	]);

test("one session at a time claims an idea, until it ends or the session does", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-claim-")));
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

		await (await t.client(ann, context)).root(async (ctx) => {
			const tasks = withTicks(
				await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never }),
				"manage",
			)!;
			const ideas = withTicks(
				await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: ideasThing as never }),
				"manage",
			)!;
			await tasks.configure({ roots: [dir], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
			const { idea } = await ideas.add({ title: "Theirs", text: "Do it.", sources: [] }, ctx);
			/** The idea on the list once `ready`. */
			const open = async (ready: (claimedBy: string) => boolean) => {
				const rows = await until(
					ideas.open,
					(now) => now.some((row) => row.idea === idea && ready(row.claimedBy)),
					within("the idea", ctx),
				);
				return rows.find((row) => row.idea === idea)!;
			};
			/** A session whose agent does `acts`, one at each `take`. */
			const agent = async (name: string, acts: Parameters<typeof scripted>[0]) => {
				const script = scripted(acts);
				const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const { session } = await tasks.create({ name, prompt: "", sources: [] }, ctx);
				const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
				const transcript = withTicks(await conversationOf(session, ctx), "read")!;
				let turn = 0;
				/** Takes the next step of its script, and answers what came of it. */
				const take = async () => {
					const n = turn++;
					await feed.submit({ parts: ["Go."], whenBusy: "followUp", requestId: `${name}-${n}` }, ctx);
					const view = await until(
						transcript.view,
						(now) => JSON.stringify(now ?? "").includes(`"Step ${n}."`),
						within(`${name}'s step ${n}`, ctx),
					);
					return new RegExp(`Came ${n}: [^"\\\\]+ get=[^"\\\\]*`).exec(JSON.stringify(view))![0];
				};
				return { session, take };
			};
			const first = await agent("First", ["claim", "claim", "claim", "release", "claim"]);
			const second = await agent("Second", ["claim", "release", "claim"]);
			const gone = (session: SessionId) => asServer((server) => archive(session, server));

			assert.equal(await first.take(), "Came 0: done | get=First | list=First");
			const claimed = await open((by) => by === "First");
			assert.deepEqual([claimed.claim, claimed.state, claimed.revision], [first.session, "open", 1]);
			// No second session claims or releases it, and it can't be started.
			assert.match(await second.take(), /First has claimed this idea.*get=First/);
			assert.match(await second.take(), /only it or a person.*get=First/);
			await assert.rejects(ideas.start({ idea, revision: 1 }, ctx), /First claimed this idea/);
			// Claiming it again changes nothing.
			assert.equal(await first.take(), "Came 1: done | get=First | list=First");

			// The person releases it, and it is free for the other.
			await ideas.unclaim({ idea }, ctx);
			assert.equal((await open((by) => by === "")).claim, "");
			assert.equal(await second.take(), "Came 2: done | get=Second | list=Second");
			// A claim doesn't outlive its session: the other claims it, and releases it itself.
			await gone(second.session);
			assert.equal(await first.take(), "Came 2: done | get=First | list=First");
			assert.equal(await first.take(), "Came 3: done | get= | list=");

			// A claim goes when the idea ends, and doesn't come back with it.
			await first.take();
			await ideas.markDone({ idea }, ctx);
			const ended = await until(ideas.ended, (rows) => rows.length === 1, within("the done idea", ctx));
			assert.deepEqual([ended[0]!.claim, ended[0]!.claimedBy], ["", ""]);
			await ideas.restore({ idea }, ctx);
			assert.equal((await open(() => true)).claim, "");

			// The page asks for the claims of sessions that are gone to be released.
			const third = await agent("Third", ["claim"]);
			await third.take();
			await ideas.prune({}, ctx);
			assert.equal((await open((by) => by === "Third")).claim, third.session);
			await gone(third.session);
			await ideas.prune({}, ctx);
			await open((by) => by === "");

			// A start goes ahead once the session that claimed the idea is gone.
			const fourth = await agent("Fourth", ["claim"]);
			await fourth.take();
			const { revision } = await open((by) => by === "Fourth");
			await gone(fourth.session);
			await ideas.start({ idea, revision }, ctx);
		}, context);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
