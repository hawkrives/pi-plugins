// A task with a user of its own has none of the MCP servers Pi runs, until its agent asks for one and a person allows it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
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
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { codingTools, units } from "./units.ts";

const SERVER = fileURLToPath(new URL("./mcp-server.cjs", import.meta.url));

const code = (label: string, lines: string) =>
	callAnswer("codemode", {
		code: `const t = async (f) => { try { return JSON.stringify(await f()); } catch (e) { return "REFUSED " + e.message; } };
return ["${label}", await t(async () => { ${lines} })].join("=> ");`,
	});

const ASK = `return tools.natsume__tasks__tasks__ask_mcp_server({ server: "Notes" });`;
const RECALL = `return tools.mcp__notes__recall({});`;

test("a task with a user of its own asks for an MCP server", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-own-mcp-")));
	const { restore } = await units(dir);
	const t = await testServer({ plugins: [...(await installed(dir, ["jj", "tasks"])), TEST_MODEL_PROVIDER] }, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	try {
		const api = clone(dir, "api");
		const ann = await owner(t, context);
		await codingTools(t);
		const thing = await asServer(async (ctx) => {
			const found = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
			return until(found, (id) => id !== "", within("tasks", ctx));
		});
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		await asServer(async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				McpServerKind,
				{
					workspace: pi,
					name: "Notes",
					input: { transport: { kind: "stdio", command: process.execPath, args: [SERVER] } },
					by: { kind: "person", person: ann.person },
				},
				ctx,
			),
		);
		const script = [
			code("before", RECALL),
			"Looked.",
			code("list", "return tools.natsume__tasks__tasks__mcp_servers({});"),
			"Listed.",
			code("declined", ASK),
			"Declined.",
			code("allowed", ASK),
			code("after", RECALL),
			"Recalled.",
			code("again", ASK),
			code("unknown", `return tools.natsume__tasks__tasks__ask_mcp_server({ server: "Nothing" });`),
			code("shown", "return tools.natsume__tasks__tasks__mcp_servers({});"),
			"Shown.",
		];
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;

		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			const tasks = withTicks(found, "manage")!;
			await tasks.configure(
				{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
				ctx,
			);
			const { session } = await tasks.create({ name: "Fix", prompt: "", sources: [api], ownUser: true }, ctx);

			const conversation = await conversationOf(session, ctx, model);
			const feed = withTicks(conversation, "send")!;
			const view = withTicks(conversation, "read")!.view;
			const say = (text: string) => feed.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
			const heard = async (label: string) => {
				const all = (now: unknown) =>
					JSON.stringify(now ?? "")
						.split(`${label}=> `)
						.slice(1);
				const now = await until(view, (each) => all(each).length > 0, within(label, ctx));
				return all(now).at(-1)!.replaceAll("\\", "");
			};

			await say("Recall.");
			assert.match(await heard("before"), /^REFUSED/);
			await say("What is there?");
			assert.match(await heard("list"), /"name":"Notes","allowed":false/);

			await say("Ask.");
			await answer(false, ctx);
			assert.match(await heard("declined"), /^REFUSED.*declined/);

			await say("Ask again.");
			await answer(true, ctx);
			assert.match(await heard("allowed"), /^[^R]/);
			assert.match(await heard("after"), /the remembered thing/);

			// Nobody is asked about a server it has, or one there isn't.
			await say("Ask once more.");
			assert.match(await heard("again"), /^REFUSED[^"]*may use Notes already/);
			assert.match(await heard("unknown"), /^REFUSED[^"]*no MCP server named Nothing. There are: Notes/);
			assert.match(await heard("shown"), /"name":"Notes","allowed":true/);

			// A task that works as the person has them all, so it has nothing to ask for.
			const shared = await tasks.create({ name: "Shared", prompt: "", sources: [api] }, ctx);
			// A session of its own reads the script from its start.
			const again = [code("shared", "return tools.natsume__tasks__tasks__mcp_servers({});"), "Done."];
			const second = await testModelProvider(t, { workspace: pi, by: ann, script: again }, context);
			const other = await conversationOf(shared.session, ctx, { ...model, provider: second });
			await withTicks(other, "send")!.submit({ parts: ["List."], whenBusy: "followUp", requestId: uuidv7() }, ctx);
			const said = await until(
				withTicks(other, "read")!.view,
				(now) => JSON.stringify(now ?? "").includes("shared=> "),
				within("shared", ctx),
			);
			assert.match(JSON.stringify(said), /shared=> REFUSED[^=]*MCP servers are yours already/);
		}, context);
	} finally {
		await t.close(context);
		restore();
		await rm(dir, { recursive: true, force: true });
	}
});

/** Answers the next request the person is asked, which is the one for Notes. */
async function answer(allow: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) {
				const request = await ctx.get(Request, { request: row.request });
				assert.match(JSON.stringify((await request.read!({}, ctx)).input), /Notes/);
				await request.answer!({ answer: { allow } }, ctx);
				return;
			}
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}
