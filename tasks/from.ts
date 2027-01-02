// A task that starts from a branch that exists on a remote, not from the default branch: to carry it on, on the
// branch's own bookmark, or only to review it, with none. The branch was there before the task, so nothing here or in
// finishing ever deletes it. The rules for what is refused are in README.md.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { jj, lines, refused, run } from "./run.ts";

const FETCH_SECONDS = 300;

/**
 * A branch or remote's name that is one word in a command, a revset and a prompt. Others write branch names, and git
 * allows `;`, `$` and quotes in them. Mosa's rule (rex-orca's src/forge.rs).
 */
export const isSafeName = (name: string) => /^[A-Za-z0-9_.+/][A-Za-z0-9_.+/-]*$/.test(name);

/** Refused unless `name` is safe (`isSafeName`). */
export function checkName(name: string): void {
	if (!isSafeName(name)) {
		throw refused(`${JSON.stringify(name)} has characters a task won't put in a command: rename it`);
	}
}

/** jj reads a name as an expression or a glob unless it is quoted. */
const quoted = (text: string) => JSON.stringify(text);
const exact = (name: string) => `exact:${quoted(name)}`;
const remoteBranch = (branch: string, remote: string) => `${quoted(branch)}@${quoted(remote)}`;

const there = async (env: ExecutionEnv, path: string, context: Context): Promise<boolean> => {
	const found = await env.exists(path, context);
	return found.ok && found.value;
};

/** The default branch of the clone at `source`, as jj's `trunk()` and git know it: its remote and its name. */
export async function defaultBranch(
	env: ExecutionEnv,
	source: string,
	context: Context,
): Promise<{ remote: string; name: string }> {
	const template = 'remote_bookmarks.map(|b| b.remote() ++ "\\t" ++ b.name()).join("\\n")';
	const at = await jj(env, source, ["log", "--no-graph", "-r", "trunk()", "-T", template], context);
	const named = lines(at).flatMap((line) => {
		const [remote = "", name = ""] = line.split("\t");
		return remote === "" || remote === "git" ? [] : [{ remote, name }];
	});
	// Other bookmarks may be on the same commit.
	const git = (await jj(env, source, ["git", "root"], context)).trim();
	const ask = ["git", `--git-dir=${git}`, "symbolic-ref", "-q", "refs/remotes/origin/HEAD"];
	const head = (await run(env, source, ask, context, 60, [0, 1])).trim().replace("refs/remotes/origin/", "");
	const usual = [head, "main", "master", "trunk"];
	const found =
		usual.flatMap((name) => named.filter((each) => each.remote === "origin" && each.name === name))[0] ??
		usual.flatMap((name) => named.filter((each) => each.name === name))[0] ??
		named[0];
	if (found === undefined) throw refused(`${source} has no default branch on a remote (jj's trunk())`);
	return found;
}

/** The clone's remotes, read without changing it; by git where jj doesn't know the clone yet. */
export async function remotesOf(
	env: ExecutionEnv,
	source: string,
	context: Context,
): Promise<{ name: string; url: string }[]> {
	// Asked of the clone itself: jj would answer for a repository around one it doesn't know.
	const argv = (await there(env, `${source}/.jj`, context))
		? ["jj", "--no-pager", "--ignore-working-copy", "git", "remote", "list"]
		: ["git", "remote", "-v"];
	const found = lines(await run(env, source, argv, context)).map((line) => line.split(/\s+/));
	// git lists each once to fetch from and once to push to.
	return [...new Map(found.map(([name, url]) => [name!, { name: name!, url: url ?? "" }])).values()];
}

/** The remote a branch is taken from when none is said: `origin`, or the only one. */
export async function usualRemote(env: ExecutionEnv, source: string, context: Context): Promise<string> {
	const names = (await remotesOf(env, source, context)).map(({ name }) => name);
	return names.length === 1 ? names[0]! : "origin";
}

/** The git checkout of `source`'s, the clone itself or a worktree, that is on `branch`; none: no checkout is. */
export async function checkedOut(
	env: ExecutionEnv,
	source: string,
	branch: string,
	context: Context,
): Promise<string | undefined> {
	if (!(await there(env, `${source}/.git`, context))) return undefined;
	const out = await run(env, source, ["git", "worktree", "list", "--porcelain"], context);
	let folder: string | undefined;
	for (const line of lines(out)) {
		if (line.startsWith("worktree ")) folder = line.slice("worktree ".length);
		else if (line === `branch refs/heads/${branch}`) return folder;
	}
	return undefined;
}

/** What a clone knows of a bookmark: the local one (`""`) and each remote's. */
type Bookmark = { remote: string; tracked: boolean; present: boolean; conflict: boolean; commit: string };

async function bookmarksNamed(env: ExecutionEnv, source: string, name: string, context: Context): Promise<Bookmark[]> {
	const fields = [
		'if(remote, remote, "")',
		'if(remote, if(tracked, "tracked", ""), "")',
		'if(present, "present", "")',
		'if(conflict, "conflict", "")',
		'if(normal_target, normal_target.commit_id(), "")',
	];
	const template = `${fields.join(' ++ "\\t" ++ ')} ++ "\\n"`;
	const out = await jj(env, source, ["bookmark", "list", "--all-remotes", "-T", template, exact(name)], context);
	return out
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => {
			const [remote = "", tracked, present, conflict, commit = ""] = line.split("\t");
			return {
				remote,
				tracked: tracked === "tracked",
				present: present === "present",
				conflict: conflict === "conflict",
				commit,
			};
		});
}

const holds = async (env: ExecutionEnv, source: string, revset: string, context: Context) =>
	(await jj(env, source, ["log", "--no-graph", "-n", "1", "-r", revset, "-T", "commit_id"], context)).trim() !== "";

export type Start = {
	/** Where the checkout starts. */
	readonly base: string;
	/** Whether taking the branch makes the clone's local bookmark. */
	readonly made: boolean;
	/** Sets the clone's bookmark on the branch, to carry it on. */
	take(): Promise<void>;
	/** Puts the clone's bookmark back as it was before `take`. */
	back(): Promise<void>;
};

const NOTHING = async () => {};

/**
 * Fetches `branch` from `remote` into the clone at `source`, and says where a task starts on it. To carry it on, refused
 * where the clone's own bookmark or checkout of that name would be taken from under someone.
 */
export async function startOn(
	env: ExecutionEnv,
	source: string,
	{ branch, remote }: { branch: string; remote: string },
	carryOn: boolean,
	/** The git checkout that was on the branch before anything fetched, which moves it too (`checkedOut`). */
	checkout: string | undefined,
	context: Context,
): Promise<Start> {
	if (!(await remotesOf(env, source, context)).some(({ name }) => name === remote)) {
		throw refused(`${source} has no remote named ${remote}`);
	}
	const fetch = ["git", "fetch", "--remote", exact(remote), "--branch", exact(branch)];
	await jj(env, source, fetch, context, FETCH_SECONDS);
	const base = remoteBranch(branch, remote);
	const known = await bookmarksNamed(env, source, branch, context);
	const theirs = known.find((each) => each.remote === remote && each.present);
	if (theirs === undefined) throw refused(`${remote} has no branch ${branch}`);
	if (!carryOn) return { base, made: false, take: NOTHING, back: NOTHING };

	if ((await defaultBranch(env, source, context)).name === branch) {
		throw refused(`${branch} is the default branch of ${source}: start from it instead of carrying it on`);
	}
	if (checkout !== undefined) {
		throw refused(`${checkout} has ${branch} checked out: switch it to another branch first, or only review`);
	}
	const local = known.find((each) => each.remote === "");
	if (local?.conflict) throw refused(`${source}: the bookmark ${branch} is in conflict: resolve it first`);
	const here = local?.present === true;
	if (!here && theirs.tracked) {
		throw refused(
			`${source}: the bookmark ${branch} was deleted and the deletion isn't pushed: push it, or forget it`,
		);
	}
	const revset = `bookmarks(${exact(branch)})`;
	const behind = here && local.commit !== theirs.commit;
	if (behind && (await holds(env, source, `${revset} ~ ::${base}`, context))) {
		throw refused(
			`${source}: its bookmark ${branch} has commits that ${remote}'s doesn't: push them or move them aside first`,
		);
	}
	const named = [exact(branch), "--remote", exact(remote)];
	const made = !here;
	return {
		base,
		made,
		take: async () => {
			if (behind) await jj(env, source, ["bookmark", "set", branch, "-r", base], context);
			if (!theirs.tracked) await jj(env, source, ["bookmark", "track", ...named], context);
		},
		back: async () => {
			if (made) {
				await jj(env, source, ["bookmark", "forget", exact(branch)], context);
				return;
			}
			if (!theirs.tracked) await jj(env, source, ["bookmark", "untrack", ...named], context);
			if (behind) {
				const back = ["bookmark", "set", "--allow-backwards", branch, "-r", local!.commit];
				await jj(env, source, back, context);
			}
		},
	};
}

/** The branches on the clone's remotes but for the default one, as they are now. */
export async function branchesOf(
	env: ExecutionEnv,
	source: string,
	context: Context,
): Promise<{ remote: string; branch: string }[]> {
	const remotes = (await remotesOf(env, source, context)).map(({ name }) => name);
	const all = ["git", "fetch", ...remotes.flatMap((remote) => ["--remote", exact(remote)])];
	await jj(env, source, [...all, "--branch", 'glob:"*"'], context, FETCH_SECONDS);
	const trunk = await defaultBranch(env, source, context);
	const template = 'if(remote, if(present, remote ++ "\\t" ++ name ++ "\\n"))';
	const out = await jj(env, source, ["bookmark", "list", "--all-remotes", "-T", template], context);
	return lines(out).flatMap((line) => {
		const [remote = "", branch = ""] = line.split("\t");
		const usable = remote !== "git" && branch !== trunk.name && isSafeName(branch) && isSafeName(remote);
		return usable ? [{ remote, branch }] : [];
	});
}
