// The task's agent: the guide in its prompt, and the tools to see and add repositories to propose a task, and to finish its own. All but seeing them wait for a person.

import {
	arr,
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	forbidden,
	type JsonValue,
	obj,
	type PiRoamPrincipal,
	type RequestId,
	SessionId,
	type Static,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	inEffectAt,
	type SessionObjects,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ADD_TOOL,
	AddRequest,
	FINISH_TOOL,
	type FinishReport,
	FinishRequest,
	FoundRepo,
	leftBy,
	START_TOOL,
	START_WORKERS_TOOL,
	StartInput,
	StartRequest,
	StartWorkersRequest,
	Task,
	TasksKind,
} from "./contract.ts";
import { guide } from "./guide.ts";
import { tasksPlugin } from "./plugin.ts";
import { SUBAGENTS_OR_WORKERS } from "./subagents.ts";
import { startedSchema, workerHooks, workersTool } from "./workers-agent.ts";

type Here = SessionObjects["here"];

/** The Pi's tasks, as the agents may use them. */
export async function work(here: Here, ctx: Ctx<PiRoamPrincipal>) {
	const found = await inEffectAt(here, undefined, TasksKind, ctx);
	const granted = found === undefined ? undefined : withTicks(found, "work");
	if (granted === undefined) throw forbidden("tasks: tasks are disabled here");
	return granted;
}

export default defineFacet((host, self) => {
	let runtime: () => WorkerRuntime | undefined = () => undefined;
	contribute(host, tasksPlugin.id("runtime"), (part) => {
		const values = part.registry(WorkerRuntime);
		runtime = () => values.value;
	});
	/** The session's place, once its tools are built: the gate reads the task's state through it. */
	let place: Here | undefined;
	thingHarness(self, TasksKind, () => ({
		prompt: [
			{
				key: tasksPlugin.id("guide"),
				tag: false,
				render: async ({ env }, context) => (env === undefined ? undefined : guide(env, context)),
			},
		],
	}));
	thingTools(self, TasksKind, {
		description:
			"Tasks: your session's task across several repositories: see its repositories, ask to add more, to start another task, or to finish yours.",
		tools: ({ here }) => {
			place = here;
			return [
				mine(here),
				repos(here),
				add(here),
				start(here),
				finish(here),
				startWorkers(here),
				workersTool(here, work),
			];
		},
		hooks: [
			askFirst(() => place),
			...workerHooks(
				() => place,
				work,
				() => runtime(),
			),
		],
	});
});

function mine(here: Here) {
	return defineTool({
		name: "mine",
		description:
			"Your session's task: `{ tasks: [{ name, folder, repos: [{ name, source, bookmark }] }] }`; none when the " +
			"session has no task.",
		parameters: obj({}),
		structuredOutputSchema: obj({ tasks: arr(Task) }),
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered({ tasks: await chord(async (ctx) => (await work(here, ctx)).mine({}, ctx), context) }),
	});
}

function repos(here: Here) {
	return defineTool({
		name: "repos",
		description: "The person's clones that a task can use: `{ repos: [{ name, path }] }`.",
		parameters: obj({}),
		structuredOutputSchema: obj({ repos: arr(FoundRepo) }),
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered({ repos: await chord(async (ctx) => (await work(here, ctx)).repos({}, ctx), context) }),
	});
}

function add(here: Here) {
	return defineTool({
		name: "add-repos",
		description:
			"Adds clones to your session's task, each as a checkout in the task's folder. A person is asked first. " +
			"`sources`: each a `path` from `repos`. Answers the task, with the folders' names.",
		parameters: obj({ sources: arr(str({ min: 1, max: 4096 }), { min: 1, max: 20 }) }),
		structuredOutputSchema: Task,
		execute: async ({ sources }, _api, context) =>
			answered(await chord(async (ctx) => (await work(here, ctx)).add({ sources }, ctx), context)),
	});
}

function start(here: Here) {
	return defineTool({
		name: "start",
		description:
			"Proposes a new task: a session of its own, with an agent that works in a fresh checkout of each repository. " +
			"A person reads the name, the repositories and the whole `prompt` first, and it starts only if they allow it. " +
			"Propose one when the person asked for it or the work is clearly separate from yours. `sources`: each a " +
			"`path` from `repos`; each checkout starts from the default branch on the remote, so work not pushed isn't in " +
			"it. The new agent knows nothing of this conversation: put all it needs in `prompt`. `model`: only to choose " +
			"one, its ids from pi__providers__model_provider; left out, the person's usual default. Answers `{ session }`.",
		parameters: StartInput,
		structuredOutputSchema: obj({ session: SessionId }),
		execute: async (task, api, context) => {
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked === undefined) throw forbidden("tasks: a person has to allow this task first");
			const { request } = asked;
			return answered(await chord(async (ctx) => (await work(here, ctx)).start({ request, task }, ctx), context));
		},
	});
}

function startWorkers(here: Here) {
	return defineTool({
		name: "start-workers",
		description:
			"Proposes workers for your session's task: each a task of its own, with an agent in fresh checkouts. A person " +
			`reads every prompt and allows all of them or none. ${SUBAGENTS_OR_WORKERS} Each worker's \`sources\` are \`path\`s ` +
			"from `repos`; `from`: `default` (the default branch on the remote) or `coordinator` (your last commit in " +
			"the repositories you share: commit first, and don't rewrite those commits while it runs). A worker knows " +
			"nothing of this conversation: put all it needs in `prompt`. `model`: only to choose one. Answers " +
			"`{ workers: [{ name, session?, error? }] }`; you then hear from them by yourself.",
		parameters: StartWorkersRequest.input,
		structuredOutputSchema: startedSchema,
		execute: async ({ workers }, api, context) => {
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked === undefined) throw forbidden("tasks: a person has to allow these workers first");
			const { request } = asked;
			const started = await chord(
				async (ctx) => (await work(here, ctx)).startWorkers({ request, workers }, ctx),
				context,
			);
			return answered({ workers: started });
		},
	});
}

function finish(here: Here) {
	return defineTool({
		name: "finish",
		description:
			"Asks a person to finish your session's task: it removes the task's folder with every checkout in it, and " +
			"archives this session. They see what isn't pushed and decide. Call it when they told you to finish, or offer " +
			"it once the work is merged or no longer wanted: never as a step of your own. Push what should be kept first. " +
			"Once allowed, end your answer with your last words: finishing begins when it ends. If something new is left " +
			"behind by then, the task stays and you are told.",
		parameters: obj({}),
		structuredOutputSchema: obj({}),
		execute: async (_args, api, context) => {
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked === undefined) throw forbidden("tasks: a person has to allow this first");
			const { report } = JSON.parse(asked.input) as Static<typeof FinishRequest.input>;
			const accepted = leftBy(report);
			await chord(
				async (ctx) => (await work(here, ctx)).finishMine({ request: asked.request, accepted }, ctx),
				context,
			);
			return answered({});
		},
	});
}

/** What a person is asked before call `name` with `given` runs; none: it runs at once. */
function question(name: string, given: Readonly<Record<string, unknown>>, report: FinishReport | undefined) {
	if (name === ADD_TOOL) {
		const input = { sources: given.sources } as Static<typeof AddRequest.input>;
		return {
			input,
			raise: (context: Context) =>
				raiseAsAgents(
					AddRequest,
					{ input, why: "The agent wants to work on more repositories in this task." },
					context,
				),
		};
	}
	if (name === START_TOOL) {
		const input = {
			name: given.name,
			prompt: given.prompt,
			sources: given.sources,
			...(given.model === undefined ? {} : { model: given.model }),
		} as Static<typeof StartRequest.input>;
		return {
			input,
			raise: (context: Context) =>
				raiseAsAgents(StartRequest, { input, why: "The agent wants to start a new task." }, context),
		};
	}
	if (name === START_WORKERS_TOOL) {
		const input = { why: given.why, workers: given.workers } as Static<typeof StartWorkersRequest.input>;
		return {
			input,
			raise: (context: Context) =>
				raiseAsAgents(StartWorkersRequest, { input, why: input.why.slice(0, 400) }, context),
		};
	}
	if (name === FINISH_TOOL && report !== undefined) {
		const input = { report };
		return {
			input,
			raise: (context: Context) =>
				raiseAsAgents(FinishRequest, { input, why: "The agent wants to finish this task." }, context),
		};
	}
	return undefined;
}

type Asked = { readonly request: RequestId; readonly input: string };
const ASKED = tasksPlugin.id("asked");
/** What finishing would leave behind, as the person is shown it: read once per call. */
const REPORT = tasksPlugin.id("report");

/** Parks a call that needs a person until they answer. It runs again on every wake (`pi:recipes`, rc-approvals). */
const askFirst = (place: () => Here | undefined) =>
	hook(ToolTask, {
		beforeTool: async (call, api, context: Context) => {
			let report: FinishReport | undefined;
			if (call.name === FINISH_TOOL) {
				report = await api.memo<FinishReport>(REPORT, context);
				const here = place();
				if (report === undefined && here !== undefined) {
					try {
						const now = await chord(async (ctx) => (await work(here, ctx)).mineLeft({}, ctx), context);
						report = await api.memo<FinishReport>(REPORT, now, context);
					} catch (error) {
						context.abortSignal?.throwIfAborted();
						return {
							block: `The task can't be finished: ${error instanceof Error ? error.message : String(error)}`,
						};
					}
				}
				if (report === undefined) return { block: "The task can't be read now: try again." };
			}
			// Refused before anyone is asked.
			const at = call.name === START_WORKERS_TOOL ? place() : undefined;
			// Once asked about, their names are settled: only the first look checks them.
			if (at !== undefined && (await api.memo<Asked>(ASKED, context)) === undefined) {
				const { workers } = call.arguments as Static<typeof StartWorkersRequest.input>;
				const why = await chord(async (ctx) => (await work(at, ctx)).checkWorkers({ workers }, ctx), context);
				if (why !== "") return { block: why };
			}
			const ask = question(call.name, call.arguments, report);
			if (ask === undefined) return undefined;
			const said = JSON.stringify(ask.input);
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined && asked.input !== said) {
				return { block: "The call changed after a person was asked about it." };
			}
			const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
			if (settled?.kind === "value") return allowed(settled.value) ? undefined : { block: refusal(settled.value) };
			const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				receipt = await ask.raise(withRequestInvocation(gated, context));
			} catch (error) {
				// The plugin is reloading: wait on the request already asked.
				if (asked === undefined) throw error;
				return { sleep: { signals: [RequestSettled.key(asked.request)] } };
			}
			if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, input: said }, context);
			if (receipt.status !== "open" && receipt.status !== "resolved") {
				return { block: refusal({ status: receipt.status }) };
			}
			return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
		},
	});

function allowed({ status, result }: RequestSettledValue): boolean {
	return status === "resolved" && isYes(result);
}

function isYes(result: JsonValue | undefined): boolean {
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

function refusal({ status }: Pick<RequestSettledValue, "status">): string {
	if (status === "expired" || status === "closed") return "Nobody answered the request.";
	return "A person declined this.";
}
