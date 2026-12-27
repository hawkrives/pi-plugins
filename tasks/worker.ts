// The task's agent: the guide in its prompt, and the tools to see and add repositories and to propose a task. Adding and starting wait for a person.

import {
	arr,
	type Context,
	type Ctx,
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
import { ADD_TOOL, AddRequest, FoundRepo, START_TOOL, StartInput, StartRequest, Task, TasksKind } from "./contract.ts";
import { guide } from "./guide.ts";
import { tasksPlugin } from "./plugin.ts";

type Here = SessionObjects["here"];

/** The Pi's tasks, as the agents may use them. */
async function work(here: Here, ctx: Ctx<PiRoamPrincipal>) {
	const found = await inEffectAt(here, undefined, TasksKind, ctx);
	const granted = found === undefined ? undefined : withTicks(found, "work");
	if (granted === undefined) throw forbidden("tasks: tasks are disabled here");
	return granted;
}

export default defineFacet((_host, self) => {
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
			"Tasks: your session's task across several repositories: see its repositories, ask to add more, or ask to start another task.",
		tools: ({ here }) => [mine(here), repos(here), add(here), start(here)],
		hooks: [ASK_FIRST],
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
			"it. The new agent knows nothing of this conversation: put all it needs in `prompt`. Answers `{ session }`.",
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

/** What a person is asked before call `name` with `given` runs; none: it runs at once. */
function question(name: string, given: Readonly<Record<string, unknown>>) {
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
		const input = { name: given.name, prompt: given.prompt, sources: given.sources } as Static<
			typeof StartRequest.input
		>;
		return {
			input,
			raise: (context: Context) =>
				raiseAsAgents(StartRequest, { input, why: "The agent wants to start a new task." }, context),
		};
	}
	return undefined;
}

type Asked = { readonly request: RequestId; readonly input: string };
const ASKED = tasksPlugin.id("asked");

/** Parks a call that needs a person until they answer. It runs again on every wake (`pi:recipes`, rc-approvals). */
const ASK_FIRST = hook(ToolTask, {
	beforeTool: async (call, api, context: Context) => {
		const ask = question(call.name, call.arguments);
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
