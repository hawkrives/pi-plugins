// Runs jj on a machine (the program itself, no shell), its output kept to a bound.

import { type Context, invalid, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

/** What a command answered; `cut`: its stdout passed the bound. */
export type Output = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly cut: boolean;
};

const TIMEOUT_SECONDS = 30;
const STDERR_MAX = 4 * 1024;

const OPTIONS = ["--no-pager", "--color=never", "--config", 'fsmonitor.backend="none"'];

/** Runs `argv` in `cwd`, its stdout kept to `limit` characters. */
export async function capture(
	env: ExecutionEnv,
	cwd: string,
	argv: readonly string[],
	limit: number,
	context: Context,
): Promise<Output> {
	const run = withCancel(context);
	let stdout = "";
	let stderr = "";
	let cut = false;
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: TIMEOUT_SECONDS,
			env: { LC_ALL: "C.UTF-8" },
			onOutput: (text, _context, info) => {
				if (info.stream === "stderr") {
					if (stderr.length < STDERR_MAX) stderr += text;
					return;
				}
				if (cut) return;
				stdout += text;
				if (stdout.length > limit) {
					stdout = stdout.slice(0, limit);
					cut = true;
					run.cancel(new Error("jj: output bound reached"));
				}
			},
		},
		run.context,
	);
	if (result.ok) return { exitCode: result.value.exitCode, stdout, stderr, cut };
	if (cut) return { exitCode: 0, stdout, stderr: "", cut };
	context.abortSignal?.throwIfAborted();
	const words =
		result.error.code === "timeout"
			? "it took too long"
			: result.error.code === "spawn_error"
				? `${argv[0]} is not installed on this machine`
				: result.error.message;
	throw invalid("args", `jj: ${words}`, { message: messages.message("failed", words) });
}

/**
 * Runs `jj <args>` in `cwd`, refused in jj's words unless it exits 0. `snapshot` records the files on disk in the
 * working-copy commit first; without it jj reads what was last recorded and writes nothing.
 */
export async function jj(
	env: ExecutionEnv,
	cwd: string,
	args: readonly string[],
	limit: number,
	context: Context,
	snapshot = false,
): Promise<Output> {
	const argv = ["jj", ...OPTIONS, ...(snapshot ? [] : ["--ignore-working-copy"]), ...args];
	const out = await capture(env, cwd, argv, limit, context);
	if (out.exitCode !== 0) {
		const words = out.stderr.trim().split("\n")[0] ?? "";
		throw invalid("args", `jj: ${words}`, { message: messages.message("failed", words) });
	}
	return out;
}
