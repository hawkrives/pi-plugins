// Pi's own `bash`, given a script that starts the command apart from the call (`shell.ts`). The tool still streams the
// output, cuts it and reads the exit code. What is new is how a call can end: the command goes on without it.

import {
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	described,
	num,
	obj,
	opt,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import type { ToolExecutionApi, ToolRegistration, Wrap } from "@earendil-works/pi-roam/v1/worker";
import { type Command, CommandsDoc } from "./commands.ts";
import { insist, run } from "./machine.ts";
import { checkMoved, followAgain, GONE_CODE, letGo, MOVED_CODE, run as runCommand, stop } from "./shell.ts";
import { envAt, locationOf, onPersonWaiting, type Sources } from "./sources.ts";
import type { Watcher } from "./watcher.ts";
import { alreadyRuns, BASH_DESCRIPTION, movedNote, type Why } from "./words.ts";

/** How long a call waits for its command, in seconds: when the agent doesn't say, and at most. As Claude Code. */
const DEFAULT_SECONDS = 120;
const MAX_SECONDS = 600;
/** A command gets this long to finish although a message waits: most do, and the agent is better off with the result. */
const GRACE_MS = 2000;
/** How soon a machine that couldn't be asked to let a command go is asked again. */
const RETRY_MS = 5000;

const parameters = obj(
	{
		command: described(str(), "Bash command to execute"),
		timeout: opt(
			described(
				num(),
				`Seconds to wait before the command goes on in the background (default ${DEFAULT_SECONDS}, at most ` +
					`${MAX_SECONDS}). It is never stopped for taking long.`,
			),
		),
		run_in_background: opt(
			described(bool(), "Start the command in the background at once, such as a server or a long build"),
		),
	},
	{ open: true },
);

const structuredOutputSchema = obj(
	{
		output: described(str(), "Combined stdout and stderr"),
		truncated: described(bool(), "Whether `output` omits part of the command's output"),
		fullOutputPath: opt(described(str(), "File with the complete output, when it was spilled")),
		exitCode: opt(described(num(), "Absent while the command runs in the background")),
		background: opt(
			obj({
				id: described(str(), "What the backgrounding tools call the command"),
				log: described(str(), "The file its output goes to"),
			}),
		),
	},
	{ open: true },
);

type Args = { readonly command: string; readonly timeout?: number; readonly run_in_background?: boolean };

/** What a call remembers from its first run, for the one after a restart of Pi. */
type Begun = { readonly at: number };
const BEGUN = "natsume.backgrounding.begun";

export function bashWrap(sources: Sources, watcher: Watcher): Wrap {
	return {
		kind: "tool",
		tool: "bash",
		wrap: (tool) =>
			({
				...tool,
				description: `${tool.description.replace(" Optionally provide a timeout in seconds.", "")} ${BASH_DESCRIPTION}`,
				parameters,
				structuredOutputSchema,
				// A run after a restart only follows the command: it never starts one.
				replay: "safe",
				execute: (args: Args, api, context) => execute(sources, watcher, tool, args, api, context),
			}) as ToolRegistration,
	};
}

async function execute(
	sources: Sources,
	watcher: Watcher,
	tool: ToolRegistration,
	args: Args,
	api: ToolExecutionApi,
	context: Context,
): ReturnType<ToolRegistration["execute"]> {
	const { command, timeout, run_in_background: asked = false } = args;
	if (timeout !== undefined && !(timeout > 0))
		throw new Error("Invalid timeout: must be a positive number of seconds");
	const env = api.env;
	const location = await locationOf(sources, api.conversationId, context);
	if (env === undefined || location === undefined)
		throw new Error("bash needs a machine, and this agent works on none");
	const id = String(api.taskId);
	const key = `${sources.session}-${id}`;

	const begun = await api.memo<Begun>(BEGUN, context);
	if (begun === undefined) {
		const same = Object.values((await api.snapshot(CommandsDoc, context))?.commands ?? {}).find(
			(other) =>
				!other.stopping &&
				other.command === command &&
				other.location.machine === location.machine &&
				other.folder === env.cwd,
		);
		if (same !== undefined) throw new Error(alreadyRuns(same.id, same.log));
	}
	const { at } = begun ?? (await api.memo<Begun>(BEGUN, { at: api.now() }, context));

	const seconds = Math.min(timeout ?? DEFAULT_SECONDS, MAX_SECONDS);
	let why: Why = asked ? { kind: "asked" } : { kind: "limit", seconds };
	let moving: (() => void) | undefined;
	const move = (because: Why) => {
		if (moving !== undefined) return;
		why = because;
		moving = insist(
			() => run(env, letGo(key), context),
			(error) => reportError("backgrounding: couldn't move a command", error),
			RETRY_MS,
		);
	};
	const timers = [setTimeout(() => move({ kind: "limit", seconds }), seconds * 1000)];
	const unwatch = asked
		? undefined
		: await onPersonWaiting(
				api,
				api.conversationId,
				() => timers.push(setTimeout(() => move({ kind: "message" }), Math.max(0, at + GRACE_MS - api.now()))),
				context,
			);
	let result: Awaited<ReturnType<ToolRegistration["execute"]>>;
	try {
		const script = begun === undefined ? runCommand(key, command, `${sources.session}-`, asked) : followAgain(key);
		result = await tool.execute({ command: script }, api, context);
	} catch (error) {
		// A Stop marks the task; Pi going down doesn't, and then the command goes on.
		if (await stopped(sources, api)) await run(env, stop(key), BACKGROUND_CONTEXT);
		throw error;
	} finally {
		for (const timer of timers) clearTimeout(timer);
		moving?.();
		await unwatch?.();
	}
	if (result.kind !== undefined) return result;

	const { exitCode, ...rest } = result.structuredOutput as { exitCode: number; output: string; truncated: boolean };
	if (begun !== undefined && exitCode === GONE_CODE)
		throw new Error("Interrupted by a restart of Pi. The command may not have run, or not to its end: check first.");
	// A command may exit with that code too, so its machine is asked.
	const log = exitCode === MOVED_CODE ? await run(env, checkMoved(key), context) : "";
	if (log === "") return result;

	const entry: Command = {
		id,
		key,
		command,
		folder: env.cwd,
		location,
		log,
		conversation: api.conversationId,
		startedAt: at,
		checkIns: true,
		stopping: false,
		waits: [],
		told: false,
	};
	const subagent = await api.commit(async (tx) => {
		const owner = (await tx.conversation(api.conversationId))?.owner;
		const doc = await tx.doc(CommandsDoc);
		if (doc.commands[id] === undefined) {
			doc.commands[id] = entry;
			await tx.createTask(
				watcher,
				{ id },
				{ ownership: { kind: "conversation" }, conversationId: api.conversationId, background: true },
			);
		}
		return owner !== undefined;
	}, context);
	const note = movedNote({ id, log, subagent }, why);
	// A script would go on to its next step as if this one were done.
	if (api.caller === "tools" && !asked) throw new Error(note);
	return {
		structuredOutput: { ...rest, background: { id, log } },
		diagnostics: [{ severity: "info", code: "background", message: note }],
	};
}

/** Whether the call ended because someone stopped it. */
async function stopped(sources: Sources, api: ToolExecutionApi): Promise<boolean> {
	const open = sources.harness.value;
	if (open === undefined || open.closing) return false;
	return open.durable
		.commit(async (tx) => (await tx.task(api.taskId))?.abortRequested === true, BACKGROUND_CONTEXT)
		.catch(() => false);
}

/** Runs `script` where `command` runs. */
export async function onItsMachine(sources: Sources, command: Command, script: string, context: Context) {
	const env = await envAt(sources, command.location, context);
	if (env === undefined) throw new Error("The command's machine can't be reached now");
	return run(env, script, context);
}
