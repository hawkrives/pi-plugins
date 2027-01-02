// Asking a forge through its program, `gh` or `glab`. Ported from mosa (rex-orca), src/forge.rs and
// src/mrwatch/query.rs.

import type { ForgeKind } from "./refs.ts";

export type Output = { stdout: string; stderr: string; exitCode: number };

/** Runs `gh` or `glab`; throws when it couldn't run at all. `keep`: only that many of stdout's last characters. */
export type Run = (argv: readonly string[], keep?: number) => Promise<Output>;

/** An answer for one of several things asked about, or why there is none. */
export type Answer<T> = { value: T } | { error: string };

// A forge's answer is read field by field, and each is checked where it is used.
// biome-ignore lint/suspicious/noExplicitAny: see above
export type Json = any;

export const list = (value: Json): Json[] => (Array.isArray(value?.nodes) ? value.nodes : []);

export const textOf = (value: Json): string => (typeof value === "string" ? value : "");

export const timeOf = (value: Json): number => Date.parse(textOf(value)) || 0;

/** Text from elsewhere, fit to show: one line, no control characters, not too long. */
export const printable = (text: string) =>
	text
		.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
		.trim()
		.slice(0, 300);

/** Splits `all` into pieces of at most `size`. */
export function batches<T>(all: readonly T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));
}

/**
 * Sends `query`, which names what it asks about `m0`, `m1` and so on, and answers what `read` makes of each, given the
 * person's login. One only partly answered counts as unreadable: its missing fields would pass for changes.
 */
export async function graphql<T>(
	run: Run,
	program: "gh" | "glab",
	host: string,
	query: string,
	count: number,
	read: (me: string, value: Json) => T | undefined,
): Promise<Answer<T>[]> {
	// For something it can't find, gh prints the others and still fails.
	const out = await run([program, "api", "graphql", "--hostname", host, "-f", `query=${query}`]);
	let answer: Json;
	try {
		answer = JSON.parse(out.stdout);
	} catch {
		throw new Error(`${program}: ${printable(out.stderr) || "the answer isn't JSON"}`);
	}
	const data = answer?.data;
	const errors: Json[] = Array.isArray(answer?.errors) ? answer.errors : [];
	if (typeof data !== "object" || data === null) {
		throw new Error(`${program}: ${printable(textOf(errors[0]?.message) || out.stderr) || "no data"}`);
	}
	const me = textOf(data.me?.login ?? data.me?.username);
	if (me === "") throw new Error(`not signed in to ${host}`);
	return Array.from({ length: count }, (_, i) => {
		const why = errors.find((error) => error?.path?.[0] === `m${i}`);
		if (why !== undefined) return { error: printable(textOf(why.message)) };
		const value = read(me, data[`m${i}`]);
		return value === undefined ? { error: "not found, or not readable" } : { value };
	});
}

/** What a forge's REST API answers for `path`. */
export async function rest(run: Run, program: "gh" | "glab", host: string, path: string): Promise<Json> {
	const out = await run([program, "api", "--hostname", host, path]);
	if (out.exitCode !== 0) throw new Error(`${program}: ${printable(out.stderr || out.stdout)}`);
	return JSON.parse(out.stdout);
}

/** Has a forge's REST API do something; throws what it says when it refuses. */
export async function act(
	run: Run,
	program: "gh" | "glab",
	host: string,
	method: "POST" | "PUT",
	path: string,
	fields: Readonly<Record<string, string>>,
): Promise<void> {
	const given = Object.entries(fields).flatMap(([name, value]) => ["--raw-field", `${name}=${value}`]);
	const out = await run([program, "api", "--hostname", host, "--method", method, path, ...given]);
	if (out.exitCode !== 0) throw new Error(`${program}: ${printable(out.stderr || out.stdout)}`);
}

/** The variables `gh` and `glab` read a token from. */
const TOKENS = {
	github: ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"],
	gitlab: ["GITLAB_TOKEN", "GITLAB_ACCESS_TOKEN", "OAUTH_TOKEN"],
};

/** Whether a token in the environment is meant for `host`: the one the environment names, else the forge's own. */
export function isTokensHost(
	kind: ForgeKind,
	host: string,
	env: Readonly<Record<string, string | undefined>>,
): boolean {
	const named = (...names: string[]) => {
		const value = names.map((name) => env[name]).find((each) => each !== undefined && each !== "");
		return value
			?.replace(/^[^:]+:\/\//, "")
			.replace(/\/+$/, "")
			.toLowerCase();
	};
	if (kind === "gitlab") {
		const own = named("GITLAB_HOST", "GITLAB_URI", "GL_HOST");
		return own === undefined ? host === "gitlab.com" : own === host;
	}
	// `GH_TOKEN` is for github.com even when `GH_HOST` names another.
	return host === "github.com" || named("GH_HOST") === host;
}

/**
 * The environment for the forge's program about `host`. It prefers a token in the environment to a saved login, so it
 * doesn't get one meant for another host (an empty one counts as none).
 */
export function environmentFor(kind: ForgeKind, host: string): Record<string, string> {
	if (isTokensHost(kind, host, process.env)) return {};
	return Object.fromEntries(TOKENS[kind].map((name) => [name, ""]));
}

/**
 * Whether `gh` or `glab` holds a login for `host`. Nothing is sent to the host: someone else can hand a clone a remote
 * on any host.
 */
export async function signedIn(run: Run, kind: ForgeKind, host: string): Promise<boolean> {
	if (kind === "gitlab") {
		const out = await run(["glab", "config", "get", "token", "--host", host]);
		return out.exitCode === 0 && out.stdout.trim() !== "";
	}
	let out = await run(["gh", "auth", "token", "--no-refresh", "--hostname", host]);
	// `gh` before 2.103 has no such option, and never renews here.
	if (out.stderr.includes("unknown flag: --no-refresh")) {
		out = await run(["gh", "auth", "token", "--hostname", host]);
	}
	return out.exitCode === 0 && out.stdout.trim() !== "";
}
