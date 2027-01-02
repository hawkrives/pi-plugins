// What MR watch runs on this device: jj, to read the clones and workspaces, and `gh` or `glab`, to ask a forge. Never a
// shell.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { environmentFor, type Forge, type Run, signedIn } from "./forge.ts";
import { github } from "./github.ts";
import { gitlab } from "./gitlab.ts";
import { type ForgeKind, type Project, parseRemote } from "./refs.ts";

const FETCH_SECONDS = 300;

async function exec(
	env: ExecutionEnv,
	cwd: string,
	argv: readonly string[],
	variables: Record<string, string>,
	context: Context,
	seconds: number,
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
				if (info.stream === "stdout") stdout += text;
				else if (stderr.length < 8192) stderr += text;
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
	return { stdout, stderr, exitCode: result.value.exitCode };
}

/** Runs `gh` or `glab` about `host`, without a token meant for another. */
export const runner =
	(env: ExecutionEnv, kind: ForgeKind, host: string, context: Context): Run =>
	(argv) =>
		exec(env, "/", argv, environmentFor(kind, host), context, 30);

/** The stdout of `jj <args>` in `cwd`. */
export async function jj(env: ExecutionEnv, cwd: string, args: readonly string[], context: Context): Promise<string> {
	const argv = ["jj", "--no-pager", "--color=never", ...args];
	const out = await exec(env, cwd, argv, {}, context, args[0] === "git" ? FETCH_SECONDS : 60);
	if (out.exitCode !== 0) throw new Error(`jj ${args[0]} in ${cwd}: ${out.stderr.trim().slice(0, 500)}`);
	return out.stdout;
}

/** The project the clone at `source` pushes to; `undefined` when its remote names none. */
export async function projectOf(env: ExecutionEnv, source: string, context: Context): Promise<Project | undefined> {
	const remotes = await jj(env, source, ["--ignore-working-copy", "git", "remote", "list"], context);
	const all = remotes.split("\n").map((line) => line.trim().split(/\s+/));
	const url = (all.find(([name]) => name === "origin") ?? all[0])?.[1];
	return url === undefined ? undefined : parseRemote(url);
}

export const FORGES: Record<ForgeKind, Forge> = { github, gitlab };

/** How long an answer holds, so that not every search starts a program. */
const ANSWER_HOLDS = 5 * 60_000;
const known = new Map<string, { kind: ForgeKind; until: number }>();

/**
 * Which forge `host` is, by the login held for it; refused when neither program holds one, so that nothing is sent to a
 * host nobody signed in to.
 */
export async function forgeOf(env: ExecutionEnv, host: string, context: Context): Promise<Forge> {
	const cached = known.get(host);
	if (cached !== undefined && Date.now() < cached.until) return FORGES[cached.kind];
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
		return FORGES[kind];
	}
	const programs = kinds.map((kind) => (kind === "github" ? "gh" : "glab"));
	throw new Error(
		`${programs.join(" or ")} isn't signed in to ${host}, so it isn't contacted. If you trust that host, sign in ` +
			`with \`${programs[0]} auth login --hostname ${host}\``,
	);
}

/** The revset `base` and the commits of `heads`; one the repository doesn't have adds nothing. */
export const withHeads = (base: string, heads: readonly string[]) =>
	[base, ...heads.map((id) => `present(${id})`)].join(" | ");

/** The commits of `revset` that hold work: not jj's empty, undescribed working copies. */
export async function holdsWork(env: ExecutionEnv, dir: string, head: string, base: string, context: Context) {
	const revset = `(::(${head}) ~ ::(${base})) ~ (empty() & description(exact:""))`;
	const out = await jj(env, dir, ["log", "--no-graph", "-n", "1", "-r", revset, "-T", "commit_id"], context);
	return out.trim() !== "";
}
