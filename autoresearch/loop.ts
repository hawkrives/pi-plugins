// What makes the agent go on: when it has answered, a stored task tells it to, unless the experiment is over. Pi runs no
// such task after a failure or a Stop, and then the experiment is paused.

import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineTask,
	GenerationTask,
	hook,
	hookTask,
	InboxDoc,
	type RunEnd,
} from "@earendil-works/pi-roam/v1/worker";
import type { Experiment } from "./contract.ts";
import { ExperimentsDoc, goesOn, shown } from "./experiments.ts";
import { autoresearchPlugin } from "./plugin.ts";
import { goOnText } from "./words.ts";

/** The message that has the agent go on. `id` keeps one that is sent twice from arriving twice. */
export const goOn = (experiment: Experiment, id: string) => ({
	...inputDraft({ kind: "plugin", plugin: autoresearchPlugin.name, name: "Autoresearch" }, goOnText(experiment), []),
	whenBusy: "followUp" as const,
	requestId: `inputs:plugin:${autoresearchPlugin.name}:${id}`,
});

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;

export const GoOnTask = defineTask<null, { phase: "tell" }, null>({
	name: autoresearchPlugin.id("go-on"),
	version: 1,
	initial: () => ({ phase: "tell" }),
	phases: {
		tell: async (_task, runtime, context) => {
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				const experiment = (await tx.doc(ExperimentsDoc)).experiments.at(-1);
				const waiting = (await tx.doc(InboxDoc, runtime.conversationId)).items.length;
				// Something else is next, a person's message maybe: this is asked again at the end of that turn.
				if (experiment !== undefined && waiting === 0 && goesOn(experiment))
					await conversation.admit(tx, goOn(shown(experiment), String(runtime.taskId)));
				return DONE;
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** Why a turn's end pauses the experiment, if it does. */
export function pausedBy(end: RunEnd): { readonly reason: "stopped" | "failed"; readonly note: string } | undefined {
	if (end.kind === "answered") {
		if (end.cut === undefined) return undefined;
		return { reason: end.cut === "aborted" ? "stopped" : "failed", note: "" };
	}
	if (end.reason === "nothing_to_answer") return undefined;
	if (end.reason === "aborted" || end.reason === "reset") return { reason: "stopped", note: "" };
	return { reason: "failed", note: end.detail ?? end.reason };
}

/** `ended`: pauses the experiment of `conversation`. */
export const loopHook = (
	ended: (conversation: ConversationId, why: NonNullable<ReturnType<typeof pausedBy>>) => Promise<void>,
) =>
	hook(GenerationTask, {
		afterRun: async (_run, api, context) => {
			const experiment = (await api.snapshot(ExperimentsDoc, context))?.experiments.at(-1);
			if (experiment?.state !== "running" || experiment.conversation !== api.conversationId) return undefined;
			return { tasks: [hookTask(GoOnTask, null)] };
		},
		onRunEnd: async (end, api) => {
			const why = pausedBy(end);
			if (why !== undefined) await ended(api.conversationId, why);
		},
	});
