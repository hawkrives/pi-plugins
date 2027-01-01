// What a review reads of a clone: its main branch as the clone last fetched it. It never fetches, and jj is told to
// leave the working copy alone, so nothing of the person's changes.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

export type Commit = {
	readonly commit: string;
	readonly date: string;
	/** When it was committed, in milliseconds. */
	readonly at: number;
	readonly title: string;
	/** The files it changed. */
	readonly files: readonly string[];
};
export type Repo = {
	readonly source: string;
	/** Its main branch's commit. */
	readonly head: string;
	/** Those since the time asked for, the newest first. */
	readonly commits: readonly Commit[];
	readonly files: ReadonlySet<string>;
};
/** Reads code as main has it; `undefined` when it isn't there or isn't text. */
export type Reader = {
	file(source: string, path: string): Promise<string | undefined>;
	diff(source: string, commit: string): Promise<string | undefined>;
};

const COMMITS = 300;
/** More output than this isn't kept. */
const MOST = 4_000_000;
const TIMEOUT_SECONDS = 60;

/** The stdout of `jj <args>` in `cwd`, which changes nothing there. */
async function jj(env: ExecutionEnv, cwd: string, args: readonly string[], context: Context): Promise<string> {
	let stdout = "";
	let stderr = "";
	const argv = ["jj", "--no-pager", "--color=never", "--ignore-working-copy", ...args];
	const result = await env.exec(
		argv,
		{
			cwd,
			timeout: TIMEOUT_SECONDS,
			env: { LC_ALL: "C.UTF-8" },
			onOutput: (text, _context, info) => {
				if (info.stream === "stdout") {
					if (stdout.length < MOST) stdout += text;
				} else if (stderr.length < 2000) stderr += text;
			},
		},
		context,
	);
	if (!result.ok) {
		context.abortSignal?.throwIfAborted();
		throw new Error(result.error.message);
	}
	if (result.value.exitCode !== 0) throw new Error(stderr.trim().split("\n")[0] || "jj failed");
	return stdout;
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

/** The clone at `source`, with its commits since `since`. Throws when it has no main branch that jj can read. */
export async function readRepo(env: ExecutionEnv, source: string, since: number, context: Context): Promise<Repo> {
	const kept = await env.exists(`${source}/.jj`, context);
	if (!kept.ok || !kept.value) throw new Error("it isn't a jj repository");
	const [head] = lines(
		await jj(env, source, ["log", "--no-graph", "-r", "trunk() ~ root()", "-T", 'commit_id ++ "\\n"'], context),
	);
	if (head === undefined) throw new Error("it has no main branch on a remote");
	const after = new Date(since).toISOString().slice(0, 19);
	const template =
		'commit_id.short(12) ++ "\\t" ++ committer.timestamp().format("%Y-%m-%d\\t%s") ++ "\\t" ++ ' +
		'diff.files().map(|file| file.path()).join("\\x1f") ++ "\\t" ++ description.first_line() ++ "\\n"';
	const commits = lines(
		await jj(
			env,
			source,
			[
				"log",
				"--no-graph",
				"-n",
				String(COMMITS),
				"-r",
				`::${head} & committer_date(after:"${after}+00:00") ~ empty()`,
				"-T",
				template,
			],
			context,
		),
	).map((line) => {
		const [commit = "", date = "", seconds = "", files = "", ...title] = line.split("\t");
		return {
			commit,
			date,
			at: Number(seconds) * 1000,
			title: title.join(" "),
			files: files.split("\x1f").filter((path) => path !== ""),
		};
	});
	const files = new Set(lines(await jj(env, source, ["file", "list", "-r", head], context)));
	return { source, head, commits, files };
}

/** Reads the code of `repos`: only files and commits they list. */
export function readerOf(env: ExecutionEnv, repos: readonly Repo[], context: Context): Reader {
	const byPath = new Map(repos.map((repo) => [repo.source, repo]));
	const read = async (source: string, args: readonly string[]) => {
		try {
			const text = await jj(env, source, args, context);
			return text.includes("\0") ? undefined : text;
		} catch {
			context.abortSignal?.throwIfAborted();
			return undefined;
		}
	};
	return {
		file: async (source, path) => {
			const repo = byPath.get(source);
			if (repo === undefined || !repo.files.has(path)) return undefined;
			return read(source, ["file", "show", "-r", repo.head, `root-file:${JSON.stringify(path)}`]);
		},
		diff: async (source, commit) => {
			if (!byPath.get(source)?.commits.some((each) => each.commit === commit)) return undefined;
			return read(source, ["diff", "--git", "-r", commit]);
		},
	};
}
