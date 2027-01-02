// What is run on this device to ask about a clone: jj, and `gh` or `glab` for its forge. Never a shell.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { environmentFor, type Run, signedIn } from "./forge.ts";
import { type ForgeKind, type Project, parseRemote } from "./refs.ts";

const FETCH_SECONDS = 300;

async function exec(
	env: ExecutionEnv,
	cwd: string,
	argv: readonly string[],
	variables: Record<string, string>,
	context: Context,
	seconds: number,
	keep = Number.POSITIVE_INFINITY,
) {
	let stdout = "";
	let stderr = "";
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: seconds,
			env: { LC_ALL: "C.UTF-8", GIT_TERMINAL_PROMPT: "0", ...variables },
			onOutput: (text, _context, info) => {
				if (info.stream === "stdout") {
					stdout += text;
					// Now and then, as each cut copies what is kept.
					if (stdout.length > 2 * keep) stdout = stdout.slice(-keep);
				} else if (stderr.length < 8192) stderr += text;
			},
		},
		context,
	);
	if (!result.ok) {
		context.abortSignal?.throwIfAborted();
		const why =
			result.error.code === "spawn_error" ? `couldn't start; is ${argv[0]} installed?` : result.error.message;
		throw new Error(`${argv[0]}: ${why}`);
	}
	return { stdout: stdout.slice(-keep), stderr, exitCode: result.value.exitCode };
}

/** Runs `gh` or `glab` about `host`, without a token meant for another. */
export const runner =
	(env: ExecutionEnv, kind: ForgeKind, host: string, context: Context): Run =>
	(argv, keep) =>
		exec(env, "/", argv, environmentFor(kind, host), context, 30, keep);

/** The stdout of `jj <args>` in `cwd`. */
export async function jj(env: ExecutionEnv, cwd: string, args: readonly string[], context: Context): Promise<string> {
	const argv = ["jj", "--no-pager", "--color=never", ...args];
	const out = await exec(env, cwd, argv, {}, context, args[0] === "git" ? FETCH_SECONDS : 60);
	if (out.exitCode !== 0) throw new Error(`jj ${args[0]} in ${cwd}: ${out.stderr.trim().slice(0, 500)}`);
	return out.stdout;
}

/** The project that the remotes name, one to a line: a name, then its URL. */
function projectIn(remotes: string): Project | undefined {
	const all = remotes.split("\n").map((line) => line.trim().split(/\s+/));
	const url = (all.find(([name]) => name === "origin") ?? all[0])?.[1];
	return url === undefined ? undefined : parseRemote(url);
}

/** The project the clone at `source` pushes to; `undefined` when its remote names none. */
export async function projectOf(env: ExecutionEnv, source: string, context: Context): Promise<Project | undefined> {
	return projectIn(await jj(env, source, ["--ignore-working-copy", "git", "remote", "list"], context));
}

/** As `projectOf`, for a clone that only Git knows. */
export async function gitProjectOf(env: ExecutionEnv, source: string, context: Context): Promise<Project | undefined> {
	const out = await exec(env, source, ["git", "remote", "-v"], {}, context, 60);
	if (out.exitCode !== 0) throw new Error(`git remote in ${source}: ${out.stderr.trim().slice(0, 500)}`);
	return projectIn(out.stdout);
}

/** How long an answer holds, so that not every search starts a program. */
const ANSWER_HOLDS = 5 * 60_000;
const known = new Map<string, { kind: ForgeKind; until: number }>();

/**
 * Which forge `host` is, by the login held for it; refused when neither program holds one, so that nothing is sent to a
 * host nobody signed in to.
 */
export async function kindOf(env: ExecutionEnv, host: string, context: Context): Promise<ForgeKind> {
	const cached = known.get(host);
	if (cached !== undefined && Date.now() < cached.until) return cached.kind;
	const kinds: readonly ForgeKind[] =
		host === "github.com" ? ["github"] : host.includes("gitlab") ? ["gitlab"] : ["gitlab", "github"];
	for (const kind of kinds) {
		const yes = await signedIn(runner(env, kind, host, context), kind, host).catch((error: unknown) => {
			context.abortSignal?.throwIfAborted();
			if (kinds.length === 1) throw error;
			return false;
		});
		if (!yes) continue;
		known.set(host, { kind, until: Date.now() + ANSWER_HOLDS });
		return kind;
	}
	const programs = kinds.map((kind) => (kind === "github" ? "gh" : "glab"));
	throw new Error(
		`${programs.join(" or ")} isn't signed in to ${host}, so it isn't contacted. If you trust that host, sign in ` +
			`with \`${programs[0]} auth login --hostname ${host}\``,
	);
}
