// The lines on a session's worker: what the agent did in each run of its work, in a few words of a cheap model. Written
// when a page shows the run, so nothing is spent on a session nobody opens, and kept, so each is written once.
import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type FacetHost,
	method,
	nullable,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	admitBySessionAccess,
	type Conversation,
	type EntryId,
	recordUsage,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { type InterfaceHeld, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { cheapModel } from "../shared/cheap.ts";
import { textOf } from "../shared/turns.ts";
import { Doings, type RunAsked } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";
import { asked, INSTRUCTIONS, linesIn, runReader } from "./runs.ts";

const TIMEOUT = 45_000;
/** Some 5,000 tokens in and 60 out. */
const IN_PER_OUT = 80;
/** How many entries of a run are read at most. */
const PAGE = 50;
const PAGES_MAX = 6;

const LINE = { conversation: str<ConversationKey>(), last: str(), line: str() };
const Lines = titlesPlugin.table("lines", { version: 1, columns: LINE, key: ["conversation", "last"] });

/** The lines written so far. This plugin's only: it checks no caller. */
const LineStore = titlesPlugin.local("line-store", {
	version: 1,
	params: {},
	members: {
		known: method(obj({ conversation: ConversationKey, lasts: arr(str()) }), arr(nullable(str()))),
		put: method(obj({ lines: arr(obj(LINE)) })),
	},
});

/** Serves them; `held`: the model providers the session's agents hold now. */
export function serveDoings(
	host: FacetHost<PiRoamPrincipal>,
	held: () => readonly InterfaceHeld<typeof ModelProvider>[],
): void {
	host.serve(LineStore, (_params, self) => {
		const lines = self.table(Lines);
		return {
			known: ({ conversation, lasts }, ctx) =>
				self.tx(async (tx) => {
					const rows = [];
					for (const last of lasts) rows.push((await tx.get(lines, { conversation, last }))?.line ?? null);
					return rows;
				}, ctx),
			put: ({ lines: written }, ctx) =>
				self.tx(async (tx) => {
					for (const line of written) tx.put(lines, line);
					return null;
				}, ctx),
		};
	});

	/** One request after another, so two pages that show the same run ask for it once. */
	let turn: Promise<unknown> = Promise.resolve();

	host.serve(
		Doings,
		({ conversation: key }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			const code = self.registry(ModelProviderCode);

			const known = (runs: readonly RunAsked[], context: Context) =>
				runtime.value.host.root(
					async (ctx) => (await ctx.get(LineStore, {})).known({ conversation: key, lasts: runs.map(keyOf) }, ctx),
					context,
				);

			/** Writes and keeps the lines of `runs`; `""` for one that isn't to be had. */
			const write = async (runs: readonly RunAsked[], context: Context): Promise<string[]> => {
				const none = runs.map(() => "");
				const durable = harness.value?.durable;
				const conversation = await durable?.conversation(conversationId(key), context);
				const chosen = (await conversation?.agent(context))?.model;
				if (durable === undefined || conversation === undefined || !chosen) return none;
				const quotes = await Promise.all(runs.map((run) => quoteOf(conversation, run, context)));
				const found = quotes.flatMap((quote, at) => (quote === undefined ? [] : [{ quote, at }]));
				if (found.length === 0) return none;
				const { session, host: worker } = runtime.value;
				const cheap = await cheapModel(
					{ session, host: worker, held: held(), code: (kind) => code.value.get(kind)?.value },
					{ provider: chosen.provider, own: chosen.modelId, inPerOut: IN_PER_OUT, orOwn: true },
					context,
				);
				if (cheap === undefined) return none;
				const { models, model } = cheap;
				const content = asked(found.map(({ quote }) => quote));
				const message = await models.completeSimple(
					model,
					{ systemPrompt: INSTRUCTIONS, messages: [{ role: "user", content, timestamp: Date.now() }] },
					// Asked once: nothing would read a cache entry.
					{ signal: context.abortSignal, cacheRetention: "none" },
				);
				// What it cost counts whatever came of it.
				await durable.commit(
					(tx) => recordUsage(tx, conversation.id, "models", `${model.provider}/${model.id}`, message.usage),
					BACKGROUND_CONTEXT,
				);
				if (message.stopReason !== "stop")
					throw new Error(message.errorMessage ?? `the model ended with ${message.stopReason}`);
				const written = linesIn(textOf(message.content), found.length);
				const lines = none.map((_, at) => written[found.findIndex((one) => one.at === at)] ?? "");
				const kept = runs.flatMap((run, at) =>
					lines[at] ? [{ conversation: key, last: keyOf(run), line: lines[at] }] : [],
				);
				await worker.root(async (ctx) => (await ctx.get(LineStore, {})).put({ lines: kept }, ctx), context);
				return lines;
			};

			return {
				lines: async ({ runs }, ctx) => {
					const before = await known(runs, ctx);
					// What is there shows at once; the page asks again for the others.
					if (before.some((line) => line !== null)) return before;
					const next = turn.then(async () => {
						const context = withAbortSignal(AbortSignal.timeout(TIMEOUT), BACKGROUND_CONTEXT);
						const meanwhile = await known(runs, context);
						return meanwhile.some((line) => line !== null) ? meanwhile : await write(runs, context);
					});
					turn = next.catch(() => undefined);
					return next.catch((error: unknown) => {
						// The row keeps Pi's own words.
						reportError("titles: saying what a run did", error, BACKGROUND_CONTEXT);
						return runs.map(() => "");
					});
				},
			};
		},
		{ admit: admitBySessionAccess(Doings) },
	);
}

/** What a run's line is kept by: a turn's whole run has another line than its last part alone. */
const keyOf = ({ last, whole, after }: RunAsked) => (whole ? `turn:${after ?? ""}:${last}` : last);

/** The run `asked` about, as the request quotes it. */
async function quoteOf(conversation: Conversation, { last, before, whole, after }: RunAsked, context: Context) {
	const reader = runReader(last, whole, after);
	const range = before === null ? {} : { maxEntryId: before as EntryId };
	let cursor: Parameters<Conversation["entries"]>[2];
	for (let read = 0; read < PAGES_MAX; read++) {
		const page = await conversation.entries({ ...range, order: "descending" }, PAGE, cursor, context);
		if (page.items.some((entry) => reader.take(entry))) break;
		cursor = page.next;
		if (cursor === undefined) break;
	}
	return reader.quoted();
}
