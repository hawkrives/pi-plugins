// A Pi with Guardian, sessions whose agent does what the test scripts, and a record of what the checking models hear.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { FauxModelProvider } from "../../node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider/contract.ts";
import { installed } from "../../tasks/test/installed.ts";
import { GuardianKind } from "../contract.ts";
import type { Rule } from "../rules.ts";

const MODEL = ids.model("faux-1");
/** How the plugin's prompt starts, by which its requests are told from the agents'. */
const PROMPT = "Review one pending tool call";

type Script = readonly string[];
/** A checking model's answers, or one that no provider has. */
type Checker = Script | "gone";

export type World = Awaited<ReturnType<typeof world>>;

/** A server with `plugins`, its owner, and what ends it: a page test brings one with a browser. */
type Started = { readonly server: TestServer; readonly person: PagePerson; close(): Promise<void> };
type Start = (plugins: readonly string[]) => Promise<Started>;

const alone: Start = async (plugins) => {
	const server = await testServer({ plugins }, context);
	return { server, person: await machineOwner(server, context), close: () => server.close(context) };
};

export async function world(start = alone) {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-guardian-")));
	const log = `${folder}.heard`;
	const parts = `${folder}.installed`;
	await mkdir(parts);
	const provider = `${folder}.provider`;
	const RecordedProvider = await recordingProvider(provider, log);
	const started = await start([...(await installed(parts, ["guardian"])), provider]);
	const { person } = started;
	let t = started.server;
	let closeServer = started.close;
	const by = { kind: "person", person: person.person } as const;
	const asServer = <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(use, context);
	const as = async <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		(await t.client(person, context)).root(use, context);
	const places = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { workspace: pi, name: "Home", input: { folder: ids.folder(folder) }, by };
		return { Pi: pi, Home: (await makeWorkspace(things, Project, input, ctx)).workspace };
	});
	const made = new Map<WorkspaceId, never>();

	const makeProvider = (script: Script) =>
		asServer(async (ctx) => {
			const input = { workspace: places.Home, name: "Recorded", input: { script: [...script] }, by };
			return (await makeThing(await ctx.get(Things, {}), RecordedProvider, input, ctx))
				.thing as string as ProviderId;
		});
	const checker = async (script: Checker | undefined) => {
		if (script === undefined) return null;
		const thing = await makeProvider(script === "gone" ? [] : script);
		return { provider: thing, model: script === "gone" ? ids.model("gone") : MODEL };
	};

	async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	}

	/** Waits until the agent in `session` said `words`; its last tool result's text. */
	const answered = (session: SessionId, words = /^Done\.$/) =>
		as(async (ctx) => {
			const read = withTicks(await mainOf(session, ctx), "read")!;
			const view = await until(
				read.view,
				(now) => entriesOf(now).some((entry) => entry.kind === "pi.assistant" && words.test(textOf(entry))),
				within(`the agent saying ${words}`, ctx),
			);
			return textOf(entriesOf(view).findLast((entry) => entry.kind === "pi.tool-result"));
		});

	return {
		folder,
		home: places.Home,
		/** The Guardian of Home, once it has rules. */
		guardian: () => made.get(places.Home)!,
		answered,
		provider: makeProvider,
		/** Sets the rules and the checking models of Home, or of the whole Pi. */
		rules: async (
			rules: readonly Omit<Rule, "id">[],
			models: { readonly first?: Checker; readonly second?: Checker },
			at: keyof typeof places = "Home",
		) => {
			const reviewers = { first: await checker(models.first), second: await checker(models.second) };
			const workspace = places[at];
			const thing =
				made.get(workspace) ??
				((await asServer(async (ctx) => {
					const input = { workspace, name: "Guardian", input: {}, by };
					return (await makeThing(await ctx.get(Things, {}), GuardianKind, input, ctx)).thing;
				})) as never);
			made.set(workspace, thing);
			await as(async (ctx) => {
				const ref = withTicks(await ctx.get(GuardianKind.contract, { workspace, thing }), "configure")!;
				await ref.setRules({ rules: rules.map((rule, n) => ({ ...rule, id: `${n}` })) }, ctx);
				await ref.setReviewers({ reviewers }, ctx);
			});
			rmSync(log, { force: true });
		},
		/** A session whose agent does what `script` says, then says "Done.". */
		session: async (script: Script): Promise<SessionId> => {
			const model = { provider: await makeProvider([...script, "Done."]), model: MODEL, thinking: "off" } as const;
			return asServer(async (ctx) => {
				const input = { workspace: places.Home, name: "Errands", input: { model }, by };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx)).workspace);
			});
		},
		/** Sends `text` as the person, and waits for the agent's answer; its last tool result's text. */
		send: async (session: SessionId, text = "Go.", words?: RegExp) => {
			await as(async (ctx) => {
				const send = withTicks(await mainOf(session, ctx), "send")!;
				await send.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
			});
			return answered(session, words);
		},
		/** What each check was asked, in order. */
		heard: (): string[] =>
			existsSync(log)
				? readFileSync(log, "utf8")
						.trimEnd()
						.split("\n")
						.map((line) => JSON.parse(line))
				: [],
		/** The request that waits for the person. */
		asked: () =>
			as(async (ctx) => {
				const inbox = await ctx.get(RequestInbox, {});
				const watching = await inbox.revision.watch(ctx);
				try {
					for (;;) {
						const revision = inbox.revision.value;
						const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
						if (row !== undefined) return row.request;
						await until(inbox.revision, (now) => now !== revision, within("the approval request", ctx));
					}
				} finally {
					await watching.stop();
				}
			}),
		waiting: () => as(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx)),
		answer: (request: RequestId, allow: boolean, reason = "") =>
			as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { allow, reason } }, ctx)),
		restart: async () => {
			t = await t.restart(context);
			closeServer = () => t.close(context);
		},
		errors: () => t.errors,
		close: async () => {
			await closeServer();
			for (const path of [folder, log, parts, provider]) await rm(path, { recursive: true, force: true });
		},
	};
}

/** A copy of Pi's test model provider, which also writes what the checking models are asked to `log`, a line each. */
async function recordingProvider(to: string, log: string): Promise<typeof FauxModelProvider> {
	await cp(TEST_MODEL_PROVIDER, to, { recursive: true });
	// Where this process finds what its contract imports.
	await symlink(join(import.meta.dirname, "..", "..", "node_modules"), join(to, "node_modules"));
	// Pi keeps its own plugins' names to itself.
	for (const name of ["plugin.json", "contract.ts"]) {
		const text = await readFile(join(to, name), "utf8");
		await writeFile(join(to, name), text.replaceAll("pi.test-model-provider", "natsume.recorded-models"));
	}
	const manifest = JSON.parse(await readFile(join(to, "plugin.json"), "utf8"));
	await writeFile(join(to, "plugin.json"), JSON.stringify({ ...manifest, version: "0.0.1" }));
	const file = join(to, "worker.ts");
	const source = await readFile(file, "utf8");
	const start = "streamSimple: (model, context, options) => {";
	if (!source.includes(start)) throw new Error("Pi's test model provider changed: nothing would be recorded");
	const record = `
			const heard = JSON.stringify(context.messages);
			if (heard.includes(${JSON.stringify(PROMPT)})) {
				const said = context.messages.find(({ role }) => role === "user")?.content;
				const text = typeof said === "string" ? said : said?.map((part) => (part.type === "text" ? part.text : "")).join("");
				appendFileSync(${JSON.stringify(log)}, JSON.stringify(text) + "\\n");
			}`;
	await writeFile(file, `import { appendFileSync } from "node:fs";\n${source.replace(start, start + record)}`);
	return (await import(join(to, "contract.ts"))).FauxModelProvider;
}

const entriesOf = (view: unknown) => (view as ConversationView | null)?.entries ?? [];

/** The text of an entry's message. */
function textOf(entry: EntryRecord | undefined): string {
	const content = entry?.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return content ?? "";
	return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
