// The stored task that looks after one command in the background: it tells the agent when the command ends, and now
// and then that it still runs. It waits on the machine itself, and after a restart of Pi it waits again.

import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { defineTask, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { type Command, CommandsDoc } from "./commands.ts";
import { run } from "./machine.ts";
import { backgroundingPlugin } from "./plugin.ts";
import { type Report, readReport, stop, wait } from "./shell.ts";
import { envAt, type Sources } from "./sources.ts";
import { checkInNote, endedNote } from "./words.ts";

const MINUTE = 60_000;
/** When a machine that can't be reached is tried again. */
const RETRY_MS = MINUTE;
/** How soon to look again whether a `wait` that sees the same end has told it. */
const WAIT_ENDS_MS = 500;
/** How long a watch whose code was replaced sleeps, to wake in the new code. */
const HAND_OVER_MS = 1000;

/** How long after the check-in before it the `index`-th comes: 10 minutes, then twice as long each time, up to an hour. */
export function gap(index: number): number {
	const first = Number(process.env.PI_BACKGROUNDING_CHECK_IN_SECONDS ?? 600) * 1000;
	return Math.min(first * 2 ** index, first * 6);
}

type Input = { readonly id: string };
/** `checkIns`: how many came; `next`: when the next does, in epoch ms. */
type State = { phase: "begin" } | { phase: "watch"; checkIns: number; next: number };

export type Watcher = ReturnType<typeof watcher>;

export function watcher(sources: Sources) {
	const done = { status: "terminal", outcome: { status: "completed", result: null } } as const;
	/** Whether nobody is left to hear of it: the session or the subagent that started it is archived. */
	const abandoned = (command: Command) => {
		const settings = sources.settings.value;
		if (settings?.known !== true) return settings?.ended === true;
		return settings.ended || settings.conversations.get(conversationKey(command.conversation))?.archived === true;
	};
	const forget = async (tx: Tx, id: string) => {
		delete (await tx.doc(CommandsDoc)).commands[id];
	};
	return defineTask<Input, State, null>({
		name: backgroundingPlugin.id("watcher"),
		version: 1,
		initial: () => ({ phase: "begin" }),
		phases: {
			begin: (_task, runtime, context) =>
				runtime.commit(
					() => ({
						status: "running",
						checkpoint: { phase: "watch", checkIns: 0, next: runtime.now() + gap(0) },
					}),
					context,
				),
			watch: async (task, runtime, context) => {
				const { id } = task.input;
				const { checkpoint } = task.state;
				const sleep = (ms: number) => runtime.sleepUntil(runtime.now() + ms, checkpoint, context);
				// Before it reads: the new code may have changed what is stored, which this code then can't read.
				if (sources.replaced.aborted) return sleep(HAND_OVER_MS);
				const command = (await runtime.snapshot(CommandsDoc, context))?.commands[id];
				if (command === undefined) return runtime.commit(() => done, context);
				const env = await envAt(sources, command.location, context).catch(() => undefined);
				if (env === undefined) return sleep(RETRY_MS);
				if (abandoned(command)) {
					await run(env, stop(command.key), context);
					return runtime.commit(async (tx) => {
						await forget(tx, id);
						return done;
					}, context);
				}
				let report: Report;
				try {
					const seconds = Math.max(1, (checkpoint.next - runtime.now()) / 1000);
					const either = [sources.replaced, ...(context.abortSignal === undefined ? [] : [context.abortSignal])];
					report = readReport(
						await run(env, wait(command.key, seconds), withAbortSignal(AbortSignal.any(either), context)),
					);
				} catch {
					// The session was archived: its worker goes, and its commands with it.
					if (context.abortSignal?.aborted === true && abandoned(command))
						await run(env, stop(command.key), BACKGROUND_CONTEXT);
					context.abortSignal?.throwIfAborted();
					if (sources.replaced.aborted) return sleep(HAND_OVER_MS);
					return sleep(RETRY_MS);
				}
				if (report.state === "running" && runtime.now() < checkpoint.next)
					return runtime.commit(() => ({ status: "running", checkpoint }), context);
				const conversation = (await runtime.conversation(command.conversation, context))!;
				const about = { ...command, ms: runtime.now() - command.startedAt };
				const tell = (tx: Tx, text: string, name: string) =>
					conversation.admit(tx, {
						...inputDraft({ kind: "plugin", plugin: backgroundingPlugin.name, name: "Backgrounding" }, text, []),
						whenBusy: "steer",
						// As Pi names a plugin's inputs: others tell by it who started a turn.
						requestId: `inputs:plugin:${backgroundingPlugin.name}:${runtime.taskId}:${name}`,
					});
				return runtime.commit(async (tx) => {
					// As it is now: a stop or a switch may have come while this waited.
					const now = (await tx.doc(CommandsDoc)).commands[id];
					if (report.state !== "running") {
						for (const id of now?.waits ?? [])
							if ((await tx.task(id))?.state.status !== "terminal")
								return { status: "sleeping", until: runtime.now() + WAIT_ENDS_MS, checkpoint };
						if (now !== undefined && !now.stopping && !now.told)
							await tell(tx, endedNote(about, report), "ended");
						await forget(tx, id);
						return done;
					}
					const checkIns = checkpoint.checkIns + 1;
					const next = gap(checkIns);
					if (now?.checkIns === true) await tell(tx, checkInNote(about, report, next), `check-in-${checkIns}`);
					return { status: "running", checkpoint: { phase: "watch", checkIns, next: runtime.now() + next } };
				}, context);
			},
		},
		abort: async (task, runtime, context) => {
			const command = (await runtime.snapshot(CommandsDoc, context))?.commands[task.input.id];
			const env = command && (await envAt(sources, command.location, context).catch(() => undefined));
			if (command !== undefined && env !== undefined) await run(env, stop(command.key), context).catch(() => {});
			await runtime.commit(async (tx) => {
				await forget(tx, task.input.id);
				return { status: "terminal", outcome: { status: "aborted" } };
			}, context);
		},
	});
}
