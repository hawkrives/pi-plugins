// Finding the repositories a task can use, and naming what a task makes.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { FoundRepo } from "./contract.ts";
import { REPO_NAME } from "./marker.ts";
import { lines, refused, run } from "./run.ts";

/** How deep below a root to look for a clone's `.git` or `.jj`. */
const DEPTH = 4;
const FOUND_MAX = 500;

/**
 * The clones below `roots`, by name. Not the second checkouts (a git worktree, a jj workspace), nor what is inside a
 * clone, a hidden folder or `skip`. `find` reads only names, so folders with very many files cost little.
 */
export async function findRepos(
	env: ExecutionEnv,
	roots: readonly string[],
	skip: string,
	context: Context,
): Promise<FoundRepo[]> {
	const starts = await Promise.all(roots.map((root) => fullPath(env, root, context)));
	const known = (
		await Promise.all(
			starts.map(async (start) => ((await kindAt(env, start, context)) === "directory" ? [start] : [])),
		)
	).flat();
	if (known.length === 0) return [];
	const skipped = ["(", "-path", skip, "-o", "-name", "node_modules", "-o", "-name", "Library", ")", "-prune"];
	const markers = ["(", "-name", ".git", "-o", "-name", ".jj", ")", "-print", "-prune"];
	const argv = ["find", ...known, "-mindepth", "1", "-maxdepth", String(DEPTH), ...skipped, "-o", ...markers];
	// 1: a folder couldn't be read, and the rest was.
	const out = await run(env, known[0]!, [...argv, "-o", "-name", ".*", "-prune"], context, 60, [0, 1]);
	const dirs = [...new Set(lines(out).map((path) => path.slice(0, path.lastIndexOf("/"))))].sort();
	// A home folder kept in git is still a place to look.
	const outer = dirs.filter((dir) => !dirs.some((each) => dir.startsWith(`${each}/`) && !starts.includes(each)));
	const own = await Promise.all(
		outer.slice(0, FOUND_MAX).map(async (dir) => ((await isClone(env, dir, context)) ? [dir] : [])),
	);
	return own
		.flat()
		.map((path) => ({ name: baseName(path), path }))
		.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
}

async function kindAt(env: ExecutionEnv, path: string, context: Context): Promise<string | undefined> {
	const info = await env.fileInfo(path, context);
	return info.ok ? info.value.kind : undefined;
}

/** Whether `dir` holds its repository itself: a second checkout has a file that points to it. */
async function isClone(env: ExecutionEnv, dir: string, context: Context): Promise<boolean> {
	if ((await kindAt(env, `${dir}/.jj`, context)) === "directory") {
		return (await kindAt(env, `${dir}/.jj/repo`, context)) === "directory";
	}
	return (await kindAt(env, `${dir}/.git`, context)) === "directory";
}

/** `path` in full, `~` read as the machine's home. */
export async function fullPath(env: ExecutionEnv, path: string, context: Context): Promise<string> {
	const full = await env.absolutePath(path, context);
	if (!full.ok) throw refused(`${path}: ${full.error.message}`);
	return full.value.length > 1 ? full.value.replace(/\/+$/, "") : full.value;
}

export function baseName(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1);
}

/** A task's folder and workspace name from its name: a key such as ABC-12 keeps its capitals. */
export function slugOf(name: string): string {
	return name
		.split(/\s+/)
		.map((word) => (/^[A-Z]+-\d+$/.test(word) ? word : word.toLowerCase()))
		.join(" ")
		.replace(/[^A-Za-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60)
		.replace(/-+$/, "");
}

/** The folder name for the clone at `source`, its parent's name in front where `taken` has the plain one. */
export function folderName(source: string, taken: readonly string[]): string {
	const [parent = "", name = ""] = source.split("/").slice(-2);
	const clean = (text: string) => text.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "");
	for (const candidate of [clean(name), clean(`${parent}-${name}`)]) {
		if (REPO_NAME.test(candidate) && !taken.includes(candidate)) return candidate;
	}
	throw refused(`${source} has the same name as another repository in the task`);
}
