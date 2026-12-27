// Jujutsu as a version control backend. A repository's stack is the commits from where the working copy left
// `trunk()` to `@`, newest first; `@` is the entry `working` while it isn't empty. Commits are named by change id, which
// survives rewrites (by commit id while the change is divergent).

import { type Context, epochOf, type FolderPath, invalid } from "@earendil-works/pi-roam/v1";
import { type ExecutionEnv, placedFolder } from "@earendil-works/pi-roam/v1/server";
import type { VcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import {
	FILES_MAX,
	PATCH_MAX,
	type Revision,
	STACK_MAX,
	type Stack,
	type VcsRange,
} from "@earendil-works/pi-roam/v1/vcs";
import { capture, jj } from "./jj-run.ts";
import { messages } from "./messages.ts";
import { changedFiles, ENTRY_TEMPLATE, entries, folderCandidates, grouped } from "./parse.ts";

export const WORKING = "working";

const SMALL = 64 * 1024;
const LARGE = 16 * 1024 * 1024;

/** A change id or a commit id: nothing a revset would read as an operator or an option. */
const ID = /^(?:[k-z]{32}|[0-9a-f]{40})$/;

export const JJ_BACKEND: VcsBackend = {
	name: "jj",
	// Above git's 0: a colocated repository is jj's.
	priority: 10,
	root: async (env, folder, context) => {
		const out = await capture(env, folder, ["jj", "--ignore-working-copy", "root"], SMALL, context).catch(
			(error: unknown) => {
				context.abortSignal?.throwIfAborted();
				// A machine without jj must not break reviews of its git repositories.
				if (error instanceof Error && error.message.includes("not installed")) return undefined;
				throw error;
			},
		);
		if (out === undefined || out.exitCode !== 0) return undefined;
		const root = out.stdout.replace(/\n$/, "");
		// A git repository nested inside the jj one is its own.
		const git = await capture(env, folder, ["git", "rev-parse", "--show-toplevel"], SMALL, context).catch(() => {
			context.abortSignal?.throwIfAborted();
			return undefined;
		});
		if (git?.exitCode === 0 && git.stdout.trim().startsWith(`${root}/`)) return undefined;
		const placed = await placedFolder(env, root, context);
		return placed.ok ? placed.value : undefined;
	},
	stack: (env, root, context) => stackOf(env, root, context),

	files: async (env, root, range, folder, context) => {
		const { args, before } = await endsOf(env, root, range, context, true);
		const paths = folder === undefined ? [] : [`root:${quoted(folder)}`];
		const [listed, patch] = await Promise.all([
			jj(env, root, ["diff", ...args, "-T", ENTRY_TEMPLATE, "--", ...paths], LARGE, context),
			jj(env, root, ["diff", ...args, "--git", "--context", "0", "--", ...paths], LARGE, context),
		]);
		const all = changedFiles(entries(listed.stdout), patch.stdout);
		const candidates = folderCandidates(all, folder);
		let existing: string[] = [];
		if (candidates.size > 0 && before !== undefined) {
			const filesets = [...candidates.keys()].map((path) => `root:${quoted(path)}`);
			const out = await jj(
				env,
				root,
				["file", "list", "-r", before, "-T", 'path ++ "\\0"', "--", ...filesets],
				LARGE,
				context,
			);
			existing = out.stdout.split("\0");
		}
		const shown = grouped(all, candidates, existing);
		shown.files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
		return {
			files: shown.files.slice(0, FILES_MAX),
			folders: shown.folders.slice(0, FILES_MAX),
			cut: shown.files.length > FILES_MAX || shown.folders.length > FILES_MAX || listed.cut,
		};
	},

	patch: async (env, root, range, file, full, context) => {
		const { args } = await endsOf(env, root, range, context, false);
		const paths = (file.previous === undefined ? [file.path] : [file.previous, file.path]).map(
			(path) => `root-file:${quoted(path)}`,
		);
		const lines = full ? "1000000000" : "3";
		const out = await jj(
			env,
			root,
			["diff", ...args, "--git", "--context", lines, "--", ...paths],
			PATCH_MAX,
			context,
		);
		return { text: out.cut ? out.stdout.slice(0, out.stdout.lastIndexOf("\n") + 1) : out.stdout, cut: out.cut };
	},
};

/** `text` as a string literal of jj's filesets and revsets. */
function quoted(text: string): string {
	return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * The `jj diff` arguments of `range`, and the revision before it: one revision against its parents, a span from the
 * first parent of its oldest end.
 */
async function endsOf(
	env: ExecutionEnv,
	root: FolderPath,
	{ from, to }: VcsRange,
	context: Context,
	snapshot: boolean,
): Promise<{ readonly args: string[]; readonly before: string | undefined }> {
	const [older, newer] = [from, to].map((end) => {
		if (end === WORKING) return "@";
		if (!ID.test(end)) throw badRevision(end);
		return end;
	}) as [string, string];
	const out = await jj(
		env,
		root,
		["log", "--no-graph", "-r", older, "-T", 'parents.map(|p| p.commit_id()).join(" ")'],
		SMALL,
		context,
		snapshot,
	);
	const before = out.stdout.split(" ")[0] || undefined;
	if (older === newer) return { args: ["-r", newer], before };
	if (before === undefined) throw badRevision(from);
	return { args: ["--from", before, "--to", newer], before };
}

type Commit = Revision & { readonly commit: string; readonly empty: boolean; readonly bookmarks: string };

const COMMIT_TEMPLATE = [
	"change_id",
	"commit_id",
	"divergent",
	"change_id.shortest(8)",
	"author.name()",
	'author.timestamp().format("%s")',
	"empty",
	"current_working_copy",
	'bookmarks.map(|b| b.name() ++ if(b.remote(), "@" ++ b.remote())).join(" ")',
	"description.first_line()",
]
	.join(' ++ "\\0" ++ ')
	.concat(' ++ "\\x1e"');

async function log(
	env: ExecutionEnv,
	root: FolderPath,
	revset: string,
	limit: number,
	context: Context,
): Promise<Commit[]> {
	const out = await jj(
		env,
		root,
		["log", "--no-graph", "-n", String(limit), "-r", revset, "-T", COMMIT_TEMPLATE],
		4 * 1024 * 1024,
		context,
	);
	return out.stdout.split("\x1e").flatMap((record) => {
		const fields = record.split("\0");
		if (fields.length < 10) return [];
		const [change, commit, divergent, short, author, at, empty, current, bookmarks, title] = fields as string[];
		return [
			{
				revision: current === "true" ? WORKING : divergent === "true" ? commit! : change!,
				kind: current === "true" ? ("working" as const) : ("commit" as const),
				short: current === "true" ? "" : short!,
				title: current === "true" ? "" : (title || "(no description)").slice(0, 500),
				author: current === "true" ? "" : author!.slice(0, 200),
				at: epochOf(Number(at) * 1000),
				commit: commit!,
				empty: empty === "true",
				bookmarks: bookmarks!,
			},
		];
	});
}

/** The default branch's head: `trunk()`, or with no remote a local `main` or `master`; none without one. */
const TRUNK = 'coalesce(trunk() ~ root(), latest(bookmarks(exact:"main") ~ @) , latest(bookmarks(exact:"master") ~ @))';

async function stackOf(env: ExecutionEnv, root: FolderPath, context: Context): Promise<Stack> {
	await jj(env, root, ["log", "--no-graph", "-r", "@", "-T", '""'], SMALL, context, true);
	const [trunk] = await log(env, root, TRUNK, 1, context);
	const fork = trunk && (await log(env, root, `heads(::${trunk.commit} & ::@)`, 1, context))[0];
	// A fork at the root commit is no base.
	const base = fork && !/^0+$/.test(fork.commit) ? fork : undefined;
	const span = base ? `${base.commit}..@` : "::@ ~ root()";
	const commits = await log(env, root, span, STACK_MAX + 2, context);
	const shown = commits.filter((commit) => !(commit.kind === "working" && commit.empty));
	const branch = commits.flatMap((commit) =>
		commit.bookmarks.split(" ").filter((name) => name && !name.includes("@")),
	);
	return {
		root,
		backend: "jj",
		branch: (branch[0] ?? "").slice(0, 300),
		base: base ? { name: (trunk!.bookmarks.split(" ")[0] || "trunk()").slice(0, 300), revision: base.commit } : null,
		revisions: shown
			.slice(0, STACK_MAX)
			.map(({ commit: _, empty: __, bookmarks: ___, ...revision }): Revision => revision),
		cut: shown.length > STACK_MAX,
	};
}

function badRevision(revision: string) {
	return invalid("args", `jj: ${revision} is no revision of this repository`, {
		message: messages.message("badRevision"),
	});
}
