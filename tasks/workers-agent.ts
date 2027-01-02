// The agent's side of coordinators and workers: the tools, the check on a message between the two, and what a worker's
// session says of its own runs. Pi has no event for a request a run waits on, so a worker's session looks for its own
// open requests while it runs.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	obj,
	type PiRoamPrincipal,
	type SessionId,
	SessionRequests,
	str,
} from "@earendil-works/pi-roam/v1";
import { chord, GenerationTask, hook, ToolTask, type WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Task, Worker, WorkerStarted } from "./contract.ts";

type Here = SessionObjects["here"];
/** The Pi's tasks as the agents may use them, from a context of this session's worker. */
type Work = (here: Here, ctx: Ctx<PiRoamPrincipal>) => Promise<WorkTasks>;
type WorkTasks = Awaited<ReturnType<typeof import("./worker.ts").work>>;

const SEND_TOOL = "pi__agent_to_agent__messages__send";
const LOOK_EVERY_MS = 2000;
const ANSWER_MAX = 2000;

export function workersTool(here: Here, work: Work) {
	return defineTool({
		name: "workers",
		description:
			"Your task's workers: `{ workers: [{ name, session, repos, state, paused, archived, answer }] }`. You hear by yourself " +
			"when one ends its turn, fails or needs the person: don't poll this. Message one with " +
			`${SEND_TOOL} at its \`session\`. A worker that started from your commits puts its work on its own bookmark, ` +
			"which you see in the same repository (jj log): rebase it onto yours. Only the person finishes workers, and " +
			"your task can't be finished while it has them. An `archived` one's session was put away by hand, so it " +
			"does nothing and the sidebar doesn't show it, but its task is still there: the person finishes it on the Tasks page.",
		parameters: obj({}),
		structuredOutputSchema: obj({ workers: arr(Worker) }),
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered({ workers: await chord(async (ctx) => (await work(here, ctx)).workers({}, ctx), context) }),
	});
}

export const startedSchema = obj({ workers: arr(WorkerStarted) });
export const Why = str({ min: 1, max: 2000 });

/** What an input entry's author is, if it is one. */
function authorOf(entry: { readonly data?: unknown }): string | undefined {
	const data = entry.data as { readonly author?: { readonly kind?: unknown } } | undefined;
	return typeof data?.author?.kind === "string" ? data.author.kind : undefined;
}

type Entry = { readonly id: unknown; readonly data?: unknown; readonly model?: unknown };
type Entries = {
	entries(
		query: { order: "descending" },
		limit: number,
		cursor: undefined,
		context: Context,
	): Promise<{ items: readonly Entry[] }>;
};

/** The conversation's newest input, or its newest from a `from`: who sent it, and its id. */
async function newestInput(
	api: Entries,
	context: Context,
	from?: string,
): Promise<{ author: string; id: string } | undefined> {
	const { items } = await api.entries({ order: "descending" }, 200, undefined, context);
	for (const entry of items) {
		const author = authorOf(entry);
		if (author !== undefined && (from === undefined || author === from)) return { author, id: String(entry.id) };
	}
	return undefined;
}

function textOf(entry: Entry | undefined): string {
	const [message] = (entry?.model ?? []) as { readonly content?: unknown }[];
	const content = Array.isArray(message?.content) ? (message.content as { type?: string; text?: string }[]) : [];
	return content.map((part) => (part.type === "text" ? (part.text ?? "") : "")).join("");
}

/** The hooks every session with tasks' tools has; they do nothing in a session that is no coordinator or worker. */
export function workerHooks(place: () => Here | undefined, work: Work, runtime: () => WorkerRuntime | undefined) {
	/** The requests told of already, and each conversation's look for new ones. */
	const told = new Set<string>();
	const looking = new Map<string, ReturnType<typeof setInterval>>();

	const call = <T>(context: Context, run: (tasks: WorkTasks, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => {
		const here = place();
		if (here === undefined) return Promise.resolve(undefined);
		return chord(async (ctx) => run(await work(here, ctx), ctx), context);
	};
	/** The session's task, asked once: these hooks run in every session, and a session's task never changes hands. */
	let task: Task | null | undefined;
	const mine = async (context: Context): Promise<Task | undefined> => {
		if (task === undefined) {
			const found = await call(context, (tasks, ctx) => tasks.mine({}, ctx));
			if (found !== undefined) task = found[0] ?? null;
		}
		return task ?? undefined;
	};
	/**
	 * A person wrote here: the pairs this session is in start counting again. Their newest input, wherever it is: what
	 * agents sent may have come after it.
	 */
	const heed = async (api: Entries, context: Context) => {
		if ((await mine(context)) === undefined) return;
		const input = await newestInput(api, context, "person");
		if (input !== undefined) await call(context, (tasks, ctx) => tasks.heard({ input: Number(input.id) }, ctx));
	};
	/** The session's own task, when it is a worker's. */
	const own = async (context: Context) => {
		const found = await mine(context);
		return found?.coordinator === undefined ? undefined : found;
	};
	/** What a hook does besides: its failure is reported and never stops the call or the run it is on. */
	const aside = async <T>(context: Context, work: () => Promise<T>): Promise<T | undefined> => {
		try {
			return await work();
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			console.error("tasks: a worker's hook failed", error);
			return undefined;
		}
	};

	const look = async (conversation: string, context: Context) => {
		if (looking.has(conversation)) return;
		const task = await own(context);
		const worker = runtime();
		if (task === undefined || worker === undefined || looking.has(conversation)) return;
		let waited = false;
		// The call that starts the look ends before it does: the look's calls are the worker's own.
		const once = async (ctx: Ctx<PiRoamPrincipal>) => {
			const here = place();
			if (here === undefined) return;
			const tasks = await work(here, ctx);
			const requests = await ctx.get(SessionRequests, { session: worker.session });
			const { rows } = await requests.page({ closed: false, limit: 20 }, ctx);
			if (rows.length === 0 && waited) {
				waited = false;
				await tasks.notice({ kind: "resumed", text: "", id: "" }, ctx);
			}
			for (const row of rows) {
				if (told.has(row.request)) continue;
				told.add(row.request);
				waited = true;
				const text = `Your worker ${task.name} (session ${task.session}) needs the person: it waits on a request (${row.type}).`;
				await tasks.notice({ kind: "needs-you", text, id: row.request }, ctx);
			}
		};
		const timer = setInterval(() => {
			void worker.host
				.root(once, BACKGROUND_CONTEXT)
				.catch((error: unknown) => console.error("tasks: looking for requests failed", error));
		}, LOOK_EVERY_MS);
		timer.unref();
		looking.set(conversation, timer);
	};
	const stopLooking = (conversation: string) => {
		clearInterval(looking.get(conversation));
		looking.delete(conversation);
	};

	return [
		hook(ToolTask, {
			beforeTool: async (tool, api, context) => {
				await aside(context, () => look(String(api.conversationId), context));
				if (tool.name !== SEND_TOOL || typeof tool.arguments.session !== "string") return undefined;
				const to = tool.arguments.session as SessionId;
				const may = await aside(context, async () => {
					await heed(api as unknown as Entries, context);
					return call(context, (tasks, ctx) => tasks.mayTell({ to }, ctx));
				});
				return may === false
					? { block: "Paused: too many messages with no person in between. Wait for the person to write." }
					: undefined;
			},
			afterTool: async (tool, result, _api, context) => {
				if (tool.name !== SEND_TOOL || result.isError === true) return undefined;
				const to = tool.arguments.session as SessionId;
				await aside(context, () => call(context, (tasks, ctx) => tasks.told({ to }, ctx)));
				return undefined;
			},
		}),
		hook(GenerationTask, {
			onRunEnd: async (end, api, context) => {
				stopLooking(String(api.conversationId));
				const reader = api as unknown as Entries;
				const input = await newestInput(reader, context);
				// A subagent's run is its owner's business.
				if (input?.author === "conversation") return;
				await heed(reader, context);
				const task = await own(context);
				if (task === undefined) return;
				const who = `Your worker ${task.name} (session ${task.session})`;
				const answer =
					end.kind === "answered" ? textOf(await api.entry(end.answer, context)).slice(0, ANSWER_MAX) : "";
				const notice =
					end.kind === "answered"
						? { kind: "ended" as const, text: `${who} ended its turn:\n\n${answer}` }
						: end.reason === "aborted"
							? { kind: "stopped" as const, text: `${who} was stopped.` }
							: { kind: "failed" as const, text: `${who} failed: ${end.reason}.` };
				await call(context, (tasks, ctx) => tasks.notice({ ...notice, id: String(end.taskId) }, ctx));
			},
		}),
	];
}
