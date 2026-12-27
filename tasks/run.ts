// Runs a program on a machine (never a shell) and answers its output.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/** A refusal whose words people read. */
export function refused(words: string) {
	const text = words.slice(0, 1000);
	return invalid("args", `tasks: ${text}`, { message: messages.message("failed", text) });
}

/** The stdout of `argv` run in `cwd`; refused with the program's own words when its exit code isn't `allowed`. */
export async function run(
	env: ExecutionEnv,
	cwd: string,
	argv: readonly string[],
	context: Context,
	seconds = 60,
	allowed: readonly number[] = [0],
): Promise<string> {
	let stdout = "";
	let stderr = "";
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: seconds,
			// A fetch that needs a password must fail, not wait for one.
			env: { LC_ALL: "C.UTF-8", GIT_TERMINAL_PROMPT: "0" },
			onOutput: (text, _context, info) => {
				if (info.stream === "stdout") stdout += text;
				else if (stderr.length < 8192) stderr += text;
			},
		},
		context,
	);
	const what = `${argv.slice(0, 3).join(" ")} in ${cwd}`;
	if (!result.ok) {
		context.abortSignal?.throwIfAborted();
		const why =
			result.error.code === "timeout"
				? `took longer than ${seconds} seconds`
				: result.error.code === "spawn_error"
					? `couldn't start; is ${argv[0]} installed?`
					: result.error.message;
		throw refused(`${what} ${why}`);
	}
	if (!allowed.includes(result.value.exitCode)) throw refused(`${what} failed: ${stderr.trim() || "no reason given"}`);
	return stdout;
}

const JJ = ["jj", "--no-pager", "--color=never"];

/** The stdout of `jj <args>` in `cwd`. */
export function jj(env: ExecutionEnv, cwd: string, args: readonly string[], context: Context, seconds?: number) {
	return run(env, cwd, [...JJ, ...args], context, seconds);
}

/** The lines of `text` that say something. */
export function lines(text: string): string[] {
	return text.split("\n").flatMap((line) => (line.trim() === "" ? [] : [line.trimEnd()]));
}
