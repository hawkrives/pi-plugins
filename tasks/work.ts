// What a task does to repositories: a jj workspace and a bookmark of each, and taking them away without losing work.
// The rules are mosa's (rex-orca), which had them tried on real tasks.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { RepoState, TaskRepo } from "./contract.ts";
import { ignoredIn, nestedIn, untrackedIn } from "./files.ts";
import { checkedOut, type Start, startOn } from "./from.ts";
import { jj, lines, refused, run } from "./run.ts";

const FETCH_SECONDS = 300;

/** jj reads a name in a revset as an expression unless it is quoted. */
const quoted = (text: string) => JSON.stringify(text);
/** Commits that hold work: not jj's empty, undescribed working copies. */
export const working = (head: string, base: string) =>
	`(::(${head}) ~ ::(${base})) ~ (empty() & description(exact:""))`;
const bookmarkAt = (name: string) => `bookmarks(exact:${quoted(name)})`;
/** The revset `base` and the commits named by `landed`; one the repository doesn't have adds nothing. */
export const withLanded = (base: string, landed: readonly string[]) =>
	[base, ...landed.filter((id) => /^[0-9a-f]{40}$/.test(id)).map((id) => `present(${id})`)].join(" | ");

async function log(env: ExecutionEnv, dir: string, revset: string, context: Context): Promise<string[]> {
	const template =
		'change_id.shortest(8) ++ " " ++ if(description, description.first_line(), "(no description)") ++ "\\n"';
	return lines(await jj(env, dir, ["log", "--no-graph", "-n", "500", "-r", revset, "-T", template], context));
}

const there = async (env: ExecutionEnv, path: string, context: Context): Promise<boolean> => {
	const found = await env.exists(path, context);
	return found.ok && found.value;
};

/** Makes `source` ready for workspaces: a jj repository, whole, up to date, with a default branch on a remote. */
export async function ready(env: ExecutionEnv, source: string, context: Context): Promise<void> {
	if (!(await there(env, `${source}/.jj`, context))) {
		for (const busy of ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
			if (await there(env, `${source}/.git/${busy}`, context)) {
				throw refused(`${source} is in the middle of a git merge, rebase or similar; end that first`);
			}
		}
		await jj(env, source, ["git", "init", "--colocate"], context);
	}
	if (await there(env, `${source}/.git`, context)) {
		const filter = "remote.origin.partialclonefilter";
		const partial = await run(env, source, ["git", "config", "--default", "", "--get", filter], context);
		if (partial.trim() !== "") {
			// jj can't download what a partial clone lacks.
			await run(env, source, ["git", "fetch", "--refetch", "--no-filter", "origin"], context, FETCH_SECONDS);
			await run(env, source, ["git", "config", "--unset", filter], context);
		}
	}
	const remotes = await jj(env, source, ["git", "remote", "list"], context);
	if (remotes.trim() === "") throw refused(`${source} has no remote to push to`);
	await jj(env, source, ["git", "fetch"], context, FETCH_SECONDS);
	if ((await log(env, source, "trunk() & remote_bookmarks()", context)).length === 0) {
		throw refused(`${source} has no default branch on a remote (jj's trunk())`);
	}
}

/** A repository added to a task, as it is recorded, and what takes it away again if the task fails. */
export type Added = { readonly repo: TaskRepo; undo(): Promise<void> };

/**
 * Makes `repo`'s workspace in the task's folder, on the default branch with a new bookmark, or on the branch it starts
 * from (`from.ts`); leaves nothing on failure.
 */
export async function addRepo(
	env: ExecutionEnv,
	folder: string,
	workspace: string,
	repo: TaskRepo,
	context: Context,
	base = "trunk()",
): Promise<Added> {
	const { source, name, bookmark, from } = repo;
	const checkout =
		bookmark === "" || from === undefined ? undefined : await checkedOut(env, source, bookmark, context);
	await ready(env, source, context);
	const workspaces = lines(await jj(env, source, ["workspace", "list", "-T", 'name ++ "\\n"'], context));
	if (workspaces.includes(workspace)) {
		throw refused(`${source} already has a jj workspace named ${workspace}`);
	}
	let start: Start | undefined;
	if (from !== undefined) start = await startOn(env, source, from, bookmark !== "", checkout, context);
	else if ((await log(env, source, bookmarkAt(bookmark), context)).length > 0) {
		throw refused(`${source} already has a bookmark named ${bookmark}`);
	}
	const git = (await there(env, `${source}/.git`, context)) ? ["--colocate"] : [];
	try {
		await jj(
			env,
			source,
			["workspace", "add", ...git, "--name", workspace, "-r", start?.base ?? base, `${folder}/${name}`],
			context,
			FETCH_SECONDS,
		);
		if (start === undefined) {
			await jj(env, source, ["bookmark", "create", bookmark, "-r", `${quoted(workspace)}@`], context);
		} else await start.take();
	} catch (error) {
		await start?.back().catch(() => undefined);
		await forget(env, folder, workspace, repo, context).catch(() => undefined);
		throw error;
	}
	return {
		repo: start?.made ? { ...repo, from: { ...from!, made: true } } : repo,
		undo: async () => {
			await forget(env, folder, workspace, repo, context);
			if (start !== undefined) await start.back();
			else await jj(env, source, ["bookmark", "delete", `exact:${quoted(bookmark)}`], context);
		},
	};
}

/** Takes `repo`'s workspace out of its clone and removes its files. Its commits stay in the clone. */
export async function forget(
	env: ExecutionEnv,
	folder: string,
	workspace: string,
	{ source, name }: TaskRepo,
	context: Context,
): Promise<void> {
	await jj(env, source, ["--ignore-working-copy", "workspace", "forget", workspace], context);
	const removed = await env.remove(`${folder}/${name}`, { recursive: true, force: true }, context);
	if (!removed.ok) throw refused(`${folder}/${name} couldn't be removed: ${removed.error.message}`);
	if (await there(env, `${source}/.git`, context)) await run(env, source, ["git", "worktree", "prune"], context);
}

/** Whether the clone at `source` has a workspace named `workspace` or a bookmark `bookmark` (`""`: none) already. */
export async function namedIn(
	env: ExecutionEnv,
	source: string,
	workspace: string,
	bookmark: string,
	context: Context,
): Promise<boolean> {
	// A clone no task used yet has neither.
	if (!(await there(env, `${source}/.jj`, context))) return false;
	const workspaces = lines(await jj(env, source, ["workspace", "list", "-T", 'name ++ "\\n"'], context));
	if (workspaces.includes(workspace)) return true;
	return bookmark !== "" && (await log(env, source, bookmarkAt(bookmark), context)).length > 0;
}

/**
 * The last commit of the checkout `folder`/`name`, for another to start from. Refused with changes not committed: the
 * commit after would take them, moving what started from here.
 */
export async function committedHead(
	env: ExecutionEnv,
	folder: string,
	name: string,
	context: Context,
): Promise<string> {
	const dir = `${folder}/${name}`;
	const open = await log(env, dir, "@ ~ empty()", context);
	if (open.length > 0) throw refused(`${name} has changes that aren't committed: commit them first (jj commit)`);
	const head = await jj(env, dir, ["log", "--no-graph", "-r", "@-", "-T", 'commit_id ++ "\\n"'], context);
	return lines(head)[0]!;
}

/**
 * What finishing would leave behind in `repo`, and what it would delete there. Its work at `landed` is on the default
 * branch already.
 */
export async function stateOf(
	env: ExecutionEnv,
	folder: string,
	workspace: string,
	{ name, bookmark, from }: TaskRepo,
	context: Context,
	landed: readonly string[] = [],
	/** The commits whose work counts; left out: the workspace's, and those on a branch it carries on. */
	head = from === undefined || bookmark === ""
		? `${quoted(workspace)}@`
		: `${quoted(workspace)}@ | ${bookmarkAt(bookmark)}`,
	/** Learns what the remote has now. */
	refresh: () => Promise<unknown> = () => jj(env, `${folder}/${name}`, ["git", "fetch"], context, FETCH_SECONDS),
): Promise<RepoState> {
	const dir = `${folder}/${name}`;
	try {
		// Offline is fine: what jj knows then calls more work unpushed, never less.
		await refresh().catch(() => {
			context.abortSignal?.throwIfAborted();
		});
		const status = lines(await jj(env, dir, ["status"], context));
		const untracked = await untrackedIn(env, dir, status, context);
		const nested = await nestedIn(env, dir, context);
		const files = { untracked, ignored: await ignoredIn(env, dir, context), nested };
		const conflicts = await log(env, dir, `(::(${head}) ~ ::trunk()) & conflicts()`, context);
		if (conflicts.length > 0) return { name, state: "conflicts", details: conflicts, ...files };
		const unpushed = await log(env, dir, working(head, withLanded("remote_bookmarks()", landed)), context);
		// Untracked files first: they are what is really lost.
		const state = untracked.length > 0 ? "untracked" : unpushed.length > 0 ? "unpushed" : "clean";
		return { name, state, details: unpushed, ...files };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		return { name, state: "broken", details: [String(error instanceof Error ? error.message : error).slice(0, 500)] };
	}
}

/**
 * Removes `repo` from the task: its bookmark too once the default branch has all its work. A branch the task started
 * from was there before it, so it is never deleted: a local bookmark the task made for it is forgotten, which leaves the
 * remote's alone, once a remote has all its work.
 */
export async function finishRepo(
	env: ExecutionEnv,
	folder: string,
	workspace: string,
	repo: TaskRepo,
	context: Context,
	landed: readonly string[] = [],
): Promise<void> {
	const { source, bookmark, from } = repo;
	await forget(env, folder, workspace, repo, context);
	if (from !== undefined && from.made !== true) return;
	const known = await log(env, source, bookmarkAt(bookmark), context);
	const safe = from === undefined ? "trunk()" : "remote_bookmarks()";
	const left = await log(env, source, working(bookmarkAt(bookmark), withLanded(safe, landed)), context);
	if (known.length > 0 && left.length === 0) {
		const gone = from === undefined ? "delete" : "forget";
		await jj(env, source, ["bookmark", gone, `exact:${quoted(bookmark)}`], context);
	}
}
