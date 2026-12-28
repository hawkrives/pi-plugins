// What a forge is asked, whichever it is, and running its program. Ported from mosa (rex-orca), src/forge.rs and
// src/mrwatch/query.rs.

import type { ForgeKind, MrRef } from "./refs.ts";
import type { Lifecycle, MrState } from "./state.ts";

export type Output = { stdout: string; stderr: string; exitCode: number };

/** Runs `gh` or `glab`; throws when it couldn't run at all. */
export type Run = (argv: readonly string[]) => Promise<Output>;

/** A project's branch: whose MRs are wanted. */
export type Branch = { project: string; branch: string };

/** An MR found from a branch of the project's own. */
export type Found = {
	ref: MrRef;
	lifecycle: Lifecycle;
	/** When it merged or closed, in milliseconds since the epoch. */
	endedAt?: number;
	/** The commit at its head. */
	head: string;
	/** Whether it goes into its project's default branch. */
	intoDefault: boolean;
};

/** An answer for one of several things asked about, or why there is none. */
export type Answer<T> = { value: T } | { error: string };

/** An MR's own reactions: its id on the forge, whether the person opened it, and whether their 👀 is on it. */
export type Eyes = { id: string; mine: boolean; on: boolean };

export type Forge = {
	/** Whose `ref` is, and whether the person's 👀 is on it. */
	eyes(run: Run, ref: MrRef): Promise<Eyes>;
	/** Puts 👀 on `id`, a comment on `ref` or the MR itself, or takes it off. */
	react(run: Run, ref: MrRef, id: string, on: boolean): Promise<void>;
	kind: ForgeKind;
	/** The MRs from each branch, in the project and in the one it was forked from. */
	find(run: Run, host: string, asked: readonly Branch[]): Promise<Answer<Found[]>[]>;
	/** Each MR's state now. */
	look(run: Run, host: string, refs: readonly MrRef[]): Promise<Answer<MrState>[]>;
	/** The files that `ref` changes, and that its target branch has changed since the MR's branch left it. */
	overlap(run: Run, ref: MrRef): Promise<string[]>;
};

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

/** Whether someone else may have changed what a comment says. The forge doesn't always say who did. */
export function editedByOther(me: string, value: Json, editor: unknown): boolean {
	if (typeof editor === "string") return editor !== me;
	return typeof value.lastEditedAt === "string" && value.lastEditedAt !== value.createdAt;
}

/** An id that can't change the query it is put in. */
export function checkedId(id: string): string {
	if (!/^[A-Za-z0-9_=:/-]+$/.test(id)) throw new Error(`${JSON.stringify(id)} isn't an ID`);
	return id;
}

/**
 * Sends a reaction, and is content when it turns out to be as wanted anyway: GitLab refuses to do it twice, as after a
 * try whose answer was lost.
 */
export async function reacting(
	run: Run,
	program: "gh" | "glab",
	host: string,
	mutation: string,
	already: () => Promise<boolean>,
): Promise<void> {
	const out = await run([program, "api", "graphql", "--hostname", host, "-f", `query=${mutation}`]);
	let answer: Json;
	try {
		answer = JSON.parse(out.stdout);
	} catch {
		answer = undefined;
	}
	const errors = [
		answer?.errors?.[0]?.message,
		answer?.data?.awardEmojiAdd?.errors?.[0],
		answer?.data?.awardEmojiRemove?.errors?.[0],
	];
	const why = errors.find((each) => typeof each === "string") ?? (out.exitCode === 0 ? undefined : out.stderr);
	if (why === undefined && answer !== undefined) return;
	if (await already().catch(() => false)) return;
	throw new Error(`${program}: ${printable(String(why ?? "the answer isn't JSON"))}`);
}

/** A branch's name as part of a URL. */
export function inUrl(branch: string): string {
	if (!/^[A-Za-z0-9._/+@-]+$/.test(branch) || branch.includes("..")) {
		throw new Error(`the branch ${JSON.stringify(branch)} has characters that can't go in a URL`);
	}
	return branch.replaceAll("+", "%2B");
}

/** The files in both lists. It leaves out Markdown: tests seldom read it, and many MRs change one changelog. */
export const inBoth = (ours: ReadonlySet<string>, theirs: ReadonlySet<string>) =>
	[...ours].filter((path) => theirs.has(path) && !path.endsWith(".md")).sort();

/** The files a comparison of two commits lists, under their old names too. */
export function comparedFiles(files: Json, names: readonly string[]): Set<string> {
	if (!Array.isArray(files)) throw new Error("the comparison has no files");
	return new Set(files.flatMap((file) => names.map((name) => textOf(file[name])).filter((path) => path !== "")));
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
