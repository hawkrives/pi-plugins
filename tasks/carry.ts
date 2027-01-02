// Commits between the person's clone and a checkout that another user has. Neither may read the other's files, and
// neither runs git in the other's repository: a git bundle goes across. What a person is asked to push is read from
// their own clone, once the commits are there, never from what the agent says of them.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { revealed } from "../shared/revealed.ts";
import type { PushRepo, TaskRepo } from "./contract.ts";
import { checkedOut, defaultBranch } from "./from.ts";
import { jj, lines, refused, run } from "./run.ts";
import { ready, withLanded, working } from "./work.ts";

const SECONDS = 300;
/** A bundle is read whole. */
const BUNDLE_MAX = 1024 ** 3;
const LINES_MAX = 300;
const COMMIT = /^[0-9a-f]{40}$/;

/** The person's clone as git knows it: its repository, its remote and the remote's default branch. */
export type Clone = { readonly source: string; readonly git: string; readonly remote: string; readonly trunk: string };

/** The clone at `source`, made ready and up to date. */
export async function cloneAt(here: ExecutionEnv, source: string, context: Context): Promise<Clone> {
	await ready(here, source, context);
	const git = (await jj(here, source, ["git", "root"], context)).trim();
	const found = await defaultBranch(here, source, context);
	return { source, git, remote: found.remote, trunk: found.name };
}

const gitIn = (
	here: ExecutionEnv,
	{ source, git }: Clone,
	args: readonly string[],
	context: Context,
	seconds = SECONDS,
	allowed?: readonly number[],
) => run(here, source, ["git", `--git-dir=${git}`, ...args], context, seconds, allowed);

const value = <T>(what: string, got: { ok: true; value: T } | { ok: false; error: Error }): T => {
	if (!got.ok) throw refused(`${what}: ${got.error.message}`);
	return got.value;
};

/** Copies the file `from` of `a` to `to` of `b`. */
async function copy(a: ExecutionEnv, from: string, b: ExecutionEnv, to: string, context: Context): Promise<void> {
	const { size } = value(from, await a.fileInfo(from, context));
	if (size > BUNDLE_MAX) throw refused(`${from} is too large to carry over (${Math.round(size / 1e6)} MB)`);
	value(to, await b.writeFile(to, value(from, await a.readBinaryFile(from, context)), context));
}

/** Runs `use` with a new folder of `env`'s, removed afterwards. */
async function inTemp<T>(env: ExecutionEnv, context: Context, use: (dir: string) => Promise<T>): Promise<T> {
	const dir = value("a temporary folder", await env.createTempDir("pi-task-", context));
	try {
		return await use(dir);
	} finally {
		await env.remove(dir, { recursive: true, force: true }, context);
	}
}

const remoteRef = (remote: string, name: string) => `refs/remotes/${remote}/${name}`;

/** The commit `ref` is at; none: it isn't there. */
async function commitAt(
	env: ExecutionEnv,
	cwd: string,
	git: readonly string[],
	ref: string,
	context: Context,
): Promise<string | undefined> {
	const out = await run(
		env,
		cwd,
		["git", ...git, "rev-parse", "--verify", "-q", `${ref}^{commit}`],
		context,
		60,
		[0, 1, 128],
	);
	return COMMIT.test(out.trim()) ? out.trim() : undefined;
}

/** Brings the remote's branches `names` in the clone, as it last saw them, to the checkout at `dir` of the task's user. */
export async function send(
	here: ExecutionEnv,
	clone: Clone,
	task: ExecutionEnv,
	dir: string,
	names: readonly string[],
	context: Context,
): Promise<void> {
	const refs: string[] = [];
	const has = new Set<string>();
	for (const name of names) {
		const ref = remoteRef(clone.remote, name);
		const now = await commitAt(here, clone.source, [`--git-dir=${clone.git}`], ref, context);
		if (now === undefined) continue;
		const then = await commitAt(task, dir, [], ref, context);
		if (then === now) continue;
		refs.push(ref);
		// The word of the task's user: a commit the clone doesn't have is no start.
		if (
			then !== undefined &&
			(await commitAt(here, clone.source, [`--git-dir=${clone.git}`], then, context)) !== undefined
		)
			has.add(then);
	}
	if (refs.length === 0) return;
	// A branch may have moved to a commit the checkout has, which a bundle would refuse as empty: then all goes.
	const base = [...has].map((commit) => `^${commit}`);
	await inTemp(here, context, (from) =>
		inTemp(task, context, async (to) => {
			const make = (without: readonly string[]) =>
				gitIn(here, clone, ["bundle", "create", "-q", `${from}/in`, ...refs, ...without], context);
			await make(base).catch(() => make([]));
			await copy(here, `${from}/in`, task, `${to}/in`, context);
			const specs = refs.map((ref) => `+${ref}:${ref}`);
			await run(task, dir, ["git", "fetch", "-q", "--no-tags", `${to}/in`, ...specs], context, SECONDS);
		}),
	);
}

/** Makes the checkout `dir` of the task's user: a clone of its own, on the default branch, with its bookmark. */
export async function makeCheckout(
	here: ExecutionEnv,
	task: ExecutionEnv,
	dir: string,
	workspace: string,
	{ source, bookmark, from }: TaskRepo,
	context: Context,
): Promise<void> {
	const clone = await cloneAt(here, source, context);
	if (from !== undefined) {
		// Its one remote is the clone's default one.
		if (from.remote !== clone.remote) {
			throw refused(
				`${from.branch} is on ${from.remote}: a task with a user of its own takes only branches of ${clone.remote}`,
			);
		}
		if (bookmark !== "" && from.branch === clone.trunk) {
			throw refused(`${from.branch} is the default branch of ${source}: start from it instead of carrying it on`);
		}
		const fetch = ["git", "fetch", "--branch", `exact:${JSON.stringify(from.branch)}`];
		await jj(here, source, fetch, context, SECONDS);
	}
	value(dir, await task.createDir(dir, { recursive: true }, context));
	const git = (...args: string[]) => run(task, dir, ["git", ...args], context);
	await git("init", "-q", "-b", "none");
	await send(here, clone, task, dir, [clone.trunk, ...(from === undefined ? [] : [from.branch])], context);
	const url = (await gitIn(here, clone, ["remote", "get-url", clone.remote], context)).trim();
	// An address may carry a sign-in.
	await git("remote", "add", clone.remote, url.replace(/^(https?:\/\/)[^/@]*@/, "$1"));
	await git("symbolic-ref", remoteRef(clone.remote, "HEAD"), remoteRef(clone.remote, clone.trunk));
	for (const name of ["user.name", "user.email"]) {
		const said = await run(here, source, ["jj", "config", "get", name], context, 60, [0, 1]);
		if (said.trim() === "") continue;
		await jj(task, dir, ["config", "set", "--user", name, said.trim()], context);
		await git("config", "--global", name, said.trim());
	}
	const trunk = `${JSON.stringify(clone.trunk)}@${JSON.stringify(clone.remote)}`;
	await jj(task, dir, ["git", "init", "--colocate"], context);
	await jj(task, dir, ["config", "set", "--repo", 'revset-aliases."trunk()"', JSON.stringify(trunk)], context);
	await jj(task, dir, ["workspace", "rename", workspace], context);
	if (from === undefined) {
		await jj(task, dir, ["new", "trunk()"], context);
		await jj(task, dir, ["bookmark", "create", bookmark, "-r", "@"], context);
		return;
	}
	const branch = `${JSON.stringify(from.branch)}@${JSON.stringify(clone.remote)}`;
	await jj(task, dir, ["new", branch], context);
	// A review has no bookmark of its own.
	if (bookmark !== "") await jj(task, dir, ["bookmark", "track", branch], context);
}

/** Where a task's commits are kept in the clone until they are pushed or kept: no branch, so jj doesn't show them. */
const keptRef = (workspace: string, name: string) => `refs/pi-task/${workspace}/${name}`;

/** Brings `commit` of the checkout `dir` into the clone at `ref`. */
async function bring(
	here: ExecutionEnv,
	clone: Clone,
	task: ExecutionEnv,
	dir: string,
	commit: string,
	ref: string,
	context: Context,
): Promise<void> {
	if (!COMMIT.test(commit)) throw refused(`${dir}: ${revealed(commit.slice(0, 80))} is no commit`);
	const git = [`--git-dir=${clone.git}`];
	if ((await commitAt(here, clone.source, git, commit, context)) === undefined) {
		await inTemp(task, context, (from) =>
			inTemp(here, context, async (to) => {
				const out = "refs/pi-out";
				await run(task, dir, ["git", "update-ref", out, commit], context);
				await run(
					task,
					dir,
					["git", "bundle", "create", "-q", `${from}/out`, out, "--not", "--remotes"],
					context,
					SECONDS,
				);
				await copy(task, `${from}/out`, here, `${to}/out`, context);
				await gitIn(
					here,
					clone,
					[
						"-c",
						"fetch.fsckObjects=true",
						"fetch",
						"-q",
						"--no-tags",
						"--no-write-fetch-head",
						`${to}/out`,
						`+${out}:${ref}`,
					],
					context,
				);
			}),
		);
		if ((await commitAt(here, clone.source, git, ref, context)) !== commit) {
			throw refused(`${dir} handed over another commit than it said`);
		}
	}
	await gitIn(here, clone, ["update-ref", ref, commit], context);
}

/**
 * What pushing the bookmark of `repo` would do now, read from the clone: its commits and files there, and what on the
 * remote's branch they replace. None: the remote has it already.
 */
export async function pushOf(
	here: ExecutionEnv,
	task: ExecutionEnv,
	folder: string,
	workspace: string,
	repo: TaskRepo,
	context: Context,
): Promise<PushRepo | undefined> {
	const { source, name, bookmark } = repo;
	// A review pushes nothing.
	if (bookmark === "") return undefined;
	const dir = `${folder}/${name}`;
	const clone = await cloneAt(here, source, context);
	const said = await jj(
		task,
		dir,
		["log", "--no-graph", "-r", `bookmarks(exact:${JSON.stringify(bookmark)})`, "-T", 'commit_id ++ "\\n"'],
		context,
	);
	const [commit, ...more] = lines(said);
	if (commit === undefined) throw refused(`${name} has no bookmark ${bookmark}`);
	if (more.length > 0) throw refused(`${name}: the bookmark ${bookmark} is in conflict`);
	const before = await commitAt(here, source, [`--git-dir=${clone.git}`], remoteRef(clone.remote, bookmark), context);
	if (before === commit) return undefined;
	await bring(here, clone, task, dir, commit, keptRef(workspace, name), context);
	const git = (args: readonly string[], allowed?: readonly number[]) =>
		gitIn(here, clone, args, context, SECONDS, allowed);
	const log = async (...range: string[]) => {
		const found = lines(await git(["log", "--format=%h %s", "-n", String(LINES_MAX + 1), ...range])).map(revealed);
		return found.length > LINES_MAX ? [...found.slice(0, LINES_MAX), "and more, not listed"] : found;
	};
	const commits = await log(commit, "--not", `--remotes=${clone.remote}`);
	const replaced =
		before === undefined ? [] : await log(before, "--not", commit, remoteRef(clone.remote, clone.trunk));
	// What the branch had is told apart only when it is still in it.
	const since = before !== undefined && replaced.length === 0 ? before : remoteRef(clone.remote, clone.trunk);
	const base = (await git(["merge-base", since, commit], [0, 1])).trim();
	if (base === "") throw refused(`${name}: ${bookmark} has no commit in common with ${clone.trunk}`);
	const changed = await git(["diff", "--name-status", "--no-renames", "--no-ext-diff", "-z", base, commit]);
	const parts = changed.split("\0");
	const files: string[] = [];
	for (let at = 0; at + 1 < parts.length; at += 2) files.push(`${parts[at]} ${revealed(parts[at + 1]!)}`);
	return {
		name,
		remote: (await git(["remote", "get-url", clone.remote])).trim().replace(/^(https?:\/\/)[^/@]*@/, "$1"),
		bookmark,
		commit,
		before: before ?? "",
		commits,
		replaced,
		files: files.slice(0, LINES_MAX),
		more: Math.max(0, files.length - LINES_MAX),
		// What GitHub runs with the repository's secrets, or as the person.
		workflows: files.some((file) => /^\S \.github\/(workflows|actions)\//.test(file)),
	};
}

/** Pushes what a person saw, from the clone and as the person, and tells the checkout. */
export async function push(
	here: ExecutionEnv,
	task: ExecutionEnv,
	folder: string,
	{ source, name }: TaskRepo,
	{ bookmark, commit, before }: PushRepo,
	context: Context,
): Promise<Clone> {
	const clone = await cloneAt(here, source, context);
	const branch = `refs/heads/${bookmark}`;
	// As jj does: no hooks, and only while the remote's branch is where the person saw it.
	await gitIn(
		here,
		clone,
		["push", "-q", "--no-verify", `--force-with-lease=${branch}:${before}`, clone.remote, `${commit}:${branch}`],
		context,
	);
	await jj(here, source, ["--ignore-working-copy", "git", "import"], context);
	await tell(here, clone, task, `${folder}/${name}`, bookmark, context);
	return clone;
}

/** Brings the remote's default branch and `bookmark` to the checkout, as the clone last saw them. */
export async function tell(
	here: ExecutionEnv,
	clone: Clone,
	task: ExecutionEnv,
	dir: string,
	bookmark: string,
	context: Context,
): Promise<void> {
	await send(
		here,
		clone,
		task,
		dir,
		[clone.trunk, bookmark].filter((name) => name !== ""),
		context,
	);
	await jj(task, dir, ["git", "import"], context);
	if (bookmark === "") return;
	if ((await commitAt(task, dir, [], remoteRef(clone.remote, bookmark), context)) === undefined) return;
	const name = `${JSON.stringify(bookmark)}@${JSON.stringify(clone.remote)}`;
	await jj(task, dir, ["bookmark", "track", name], context);
}

/** Every commit of the checkout that holds work no remote has, as jj's revset: the task's user has no other copy. */
export const ANYWHERE = "visible_heads()";

/** Keeps the checkout's work that isn't pushed in the clone: on the task's bookmark, and more beside it if it forked. */
export async function keep(
	here: ExecutionEnv,
	task: ExecutionEnv,
	folder: string,
	workspace: string,
	{ source, name, bookmark: own }: TaskRepo,
	landed: readonly string[],
	context: Context,
): Promise<void> {
	const dir = `${folder}/${name}`;
	const clone = await cloneAt(here, source, context);
	const left = `heads(${working(ANYWHERE, withLanded("remote_bookmarks()", landed))})`;
	const heads = lines(await jj(task, dir, ["log", "--no-graph", "-r", left, "-T", 'commit_id ++ "\\n"'], context));
	const git = [`--git-dir=${clone.git}`];
	// A review has no bookmark, and what was committed in it all the same needs one.
	const bookmark = own === "" ? `pi-task/${workspace}` : own;
	for (const commit of heads) {
		await bring(here, clone, task, dir, commit, keptRef(workspace, name), context);
		// A branch the person has by now is theirs, unless this only adds to it.
		let branch = `refs/heads/${bookmark}`;
		for (let n = 2; ; n++) {
			const at = await commitAt(here, source, git, branch, context);
			if (at === undefined) break;
			// Moving it would take the person's checkout off it.
			if ((await checkedOut(here, source, branch.slice("refs/heads/".length), context)) !== undefined) {
				branch = `refs/heads/${bookmark}-${n}`;
				continue;
			}
			const base = await gitIn(here, clone, ["merge-base", at, commit], context, SECONDS, [0, 1]);
			if (base.trim() === at) break;
			branch = `refs/heads/${bookmark}-${n}`;
		}
		await gitIn(here, clone, ["update-ref", branch, commit], context);
	}
	await gitIn(here, clone, ["update-ref", "-d", keptRef(workspace, name)], context);
	if (heads.length > 0) await jj(here, source, ["--ignore-working-copy", "git", "import"], context);
}
