// The agents' tools for the commands they left running.

import {
	arr,
	bool,
	type Context,
	described,
	EpochMs,
	int,
	lit,
	obj,
	opt,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { DocumentReader, TaskId } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { onItsMachine } from "./bash.ts";
import { type Command, CommandsDoc } from "./commands.ts";
import { CHECK_INS_TOOL, LIST_TOOL, STOP_TOOL, WAIT_TOOL } from "./contract.ts";
import { readReport, stop, wait } from "./shell.ts";
import { onPersonWaiting, type Sources } from "./sources.ts";

export const DESCRIPTION =
	"Background commands: wait for, list or stop the bash commands that went on in the background. Read their output " +
	"from their log file.";

/** The longest a `wait` holds the turn, in seconds: as long as `bash` may. */
const MAX_WAIT = 600;

const id = described(str({ min: 1, max: 40 }), "The command's ID, as bash or list gave it.");

const running = async (documents: DocumentReader, context: Context) =>
	Object.values((await documents.snapshot(CommandsDoc, context))?.commands ?? {}).filter((each) => !each.stopping);

async function one(documents: DocumentReader, wanted: string, context: Context): Promise<Command> {
	const found = (await running(documents, context)).find((each) => each.id === wanted);
	if (found === undefined) throw new Error(`No command with ID ${wanted} runs in the background`);
	return found;
}

export function backgroundingTools(sources: Sources) {
	return [
		defineTool({
			name: LIST_TOOL,
			description: "Lists the session's commands that run in the background.",
			parameters: obj({}),
			structuredOutputSchema: obj({
				commands: arr(
					obj({
						id: str(),
						command: str(),
						folder: str(),
						log: str(),
						startedAt: EpochMs,
						checkIns: bool(),
					}),
				),
			}),
			replay: "safe",
			execute: async (_args, api, context) =>
				answered({
					commands: (await running(api, context)).map(({ id, command, folder, log, startedAt, checkIns }) => ({
						id,
						command,
						folder,
						log,
						startedAt: startedAt as never,
						checkIns,
					})),
				}),
		}),
		defineTool({
			name: WAIT_TOOL,
			description:
				"Waits for a background command to end, and answers its exit code and the end of its output; no message follows " +
				"then. For a script that needs the result, and for a subagent, whose answer is its report. Else end your turn: " +
				"a message comes at the end. Returns early with `running` when a person's message waits.",
			parameters: obj({
				id,
				seconds: opt(described(int({ min: 1, max: MAX_WAIT }), `At most this long (default ${MAX_WAIT}).`)),
			}),
			structuredOutputSchema: obj({
				state: described(
					union([lit("running"), lit("ended"), lit("lost")]),
					"`lost`: gone without an exit code, killed or by a restart of its machine.",
				),
				exitCode: opt(int()),
				output: described(str(), "The end of its output."),
				log: str(),
			}),
			replay: "safe",
			execute: async ({ id, seconds = MAX_WAIT }, api, context) => {
				const command = await one(api, id, context);
				const change = (to: (now: { waits: TaskId[]; told: boolean }) => void) =>
					api.commit(async (tx) => {
						const now = (await tx.doc(CommandsDoc)).commands[id];
						// Another conversation's call tells nothing to the one that started it.
						if (now?.conversation === api.conversationId) to(now);
					}, context);
				await change((now) => {
					if (!now.waits.includes(api.taskId)) now.waits.push(api.taskId);
				});
				const look = (seconds: number) =>
					onItsMachine(sources, command, wait(command.key, seconds), context).then(readReport);
				let unwatch: (() => Promise<unknown>) | undefined;
				const message = new Promise<undefined>((resolve) => {
					onPersonWaiting(api, api.conversationId, () => resolve(undefined), context).then((end) => {
						unwatch = end;
					});
				});
				const waited = look(seconds);
				// Left alone when a message wins: it ends with the call.
				waited.catch(() => {});
				const report = (await Promise.race([waited, message])) ?? (await look(0));
				await unwatch?.();
				const { state, exitCode, output } = report;
				if (state !== "running")
					await change((now) => {
						now.told = true;
					});
				return answered({ state, ...(exitCode === undefined ? {} : { exitCode }), output, log: command.log });
			},
		}),
		defineTool({
			name: STOP_TOOL,
			description: "Stops a background command and everything it started. No message follows.",
			parameters: obj({ id }),
			structuredOutputSchema: obj({ stopped: lit(true) }),
			execute: async ({ id }, api, context) => {
				const command = await one(api, id, context);
				const mark = (stopping: boolean) =>
					api.commit(async (tx) => {
						const now = (await tx.doc(CommandsDoc)).commands[id];
						if (now !== undefined) now.stopping = stopping;
					}, context);
				await mark(true);
				try {
					await onItsMachine(sources, command, stop(command.key), context);
				} catch (error) {
					await mark(false);
					throw error;
				}
				return answered({ stopped: true as const });
			},
		}),
		defineTool({
			name: CHECK_INS_TOOL,
			description:
				"Turns the messages that a background command still runs off, for one that is meant to run on, such as a " +
				"server, or on again. Its end is still told.",
			parameters: obj({ id, on: bool() }),
			structuredOutputSchema: obj({ checkIns: bool() }),
			replay: "safe",
			execute: async ({ id, on }, api, context) => {
				await one(api, id, context);
				await api.commit(async (tx) => {
					const now = (await tx.doc(CommandsDoc)).commands[id];
					if (now !== undefined) now.checkIns = on;
				}, context);
				return answered({ checkIns: on });
			},
		}),
	];
}
