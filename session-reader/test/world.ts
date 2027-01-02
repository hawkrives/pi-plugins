// A Pi with the reader, and sessions whose scripted models do what a test says.

import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { type Read, ReadRequest } from "../contract.ts";

/** A scripted tool call that reads `session` and answers what it got, or why not. */
export const readCall = (session: SessionId, args: object = {}) =>
	callAnswer("codemode", {
		code: `try {
				return "GOT " + JSON.stringify(await tools.natsume__session_reader__reader__read(${JSON.stringify({ session, ...args })}));
			} catch (error) {
				return "REFUSED " + String(error.message ?? error);
			}`,
	});

/** `prepare`: what this process needs before the server starts. */
export async function world(prepare?: (dir: string) => Promise<void>) {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-session-reader-")));
	const plugins = [...(await installed(dir, ["jj", "tasks", "session-reader"])), TEST_MODEL_PROVIDER];
	await prepare?.(dir);
	const t = await testServer({ plugins }, context);
	const ann = await owner(t, context);
	const asServer = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(work, context);
	const pi: WorkspaceId = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	let turns = 0;

	/** A session named `name`, whose model answers with `script` (or what it says of the session) from its first prompt on. */
	const session = async (name: string, script: string[] | ((session: SessionId) => string[])) => {
		const made = await asServer(async (ctx) => {
			const by = { kind: "person", person: ann.person } as const;
			const things = await ctx.get(Things, {});
			return sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by }, ctx)).workspace,
			);
		});
		const answers = typeof script === "function" ? script(made) : script;
		const provider = await testModelProvider(t, { workspace: pi, by: ann, script: answers, name }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		await (await t.client(ann, context)).root((ctx) => conversationOf(made, ctx, model), context);
		return made;
	};
	const send = (to: SessionId, text: string, by: PagePerson = ann) =>
		asServer(async (ctx) => {
			const author = { kind: "person", person: by.person, name: "Ann" } as const;
			await (await ctx.get(SessionControl, { session: to })).send(
				{ text, author, requestId: `turn-${turns++}` },
				ctx,
			);
		});
	/** Once `of`'s agent has answered `words`. */
	const answered = (of: SessionId, words: string) =>
		asServer(async (ctx) => {
			const control = await ctx.get(SessionControl, { session: of });
			for (;;) {
				const { state, answers } = await control.answer({ entries: 5 }, ctx);
				if (state === "idle" && answers.at(-1)?.text === words) return;
				await new Promise((wake) => setTimeout(wake, 100));
				ctx.abortSignal?.throwIfAborted();
			}
		});
	/** The next request `who` is asked, and the means to answer it. */
	const asked = async (who: PagePerson = ann) => {
		const client = await t.client(who, context);
		return client.root(async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const watching = await inbox.revision.watch(ctx);
			try {
				for (;;) {
					const revision = inbox.revision.value;
					for (const row of (await inbox.actionablePage({ limit: 10 }, ctx)).rows) {
						const request = await ctx.get(Request, { request: row.request });
						const seen = await request.read!({}, ctx);
						// Other cases leave questions of their own open.
						if (seen.type !== ReadRequest.name) continue;
						return {
							input: seen.input,
							request: row.request,
							answer: (answer: object) =>
								client.root(async (ctx) => {
									await (await ctx.get(Request, { request: row.request })).answer!(
										{ answer: answer as never },
										ctx,
									);
								}, context),
						};
					}
					await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
				}
			} finally {
				await watching.stop();
			}
		}, context);
	};
	/** What `of`'s reads answered, oldest first: the result, or `refused` and why. */
	const results = async (of: SessionId) => {
		const client = await t.client(ann, context);
		return client.root(async (ctx) => {
			const conversation = withTicks(await conversationOf(of, ctx), "read")!;
			const page = await conversation.entries({ limit: 100 }, ctx);
			return (page.items as { model?: { role: string; content: { text?: string }[] }[] }[]).flatMap((entry) => {
				const message = entry.model?.[0];
				if (message?.role !== "toolResult") return [];
				const [, how, what] = /(GOT|REFUSED) (.*)$/s.exec(message.content.map((part) => part.text).join("")) ?? [];
				if (how === undefined) return [];
				return [how === "GOT" ? (JSON.parse(what!) as Read) : { refused: what! }];
			});
		}, context);
	};
	return {
		results,
		t,
		ann,
		dir,
		pi,
		asServer,
		session,
		send,
		answered,
		asked,
		/** `stopped`: runs once the server has stopped, while its folder is still there. */
		async stop(stopped?: () => void) {
			await t.stop(context);
			stopped?.();
			await rm(dir, { recursive: true, force: true });
		},
	};
}
