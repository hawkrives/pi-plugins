// What finishing deletes that exists nowhere else: ignored files, files jj doesn't track, and what lies beside the
// repositories. Each is a line a person reads, and a yes covers the lines they were shown, so a line that stands for
// many files says which.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { MARKER } from "./marker.ts";
import { jj, lines, refused, run } from "./run.ts";

/** Folders that only tools fill, and can fill again: each one line, whatever is in it. */
const TOOL_MADE = new Set(
	(
		"node_modules target .next .nuxt .svelte-kit .turbo .cache .parcel-cache " +
		".venv venv __pycache__ .pytest_cache .mypy_cache .ruff_cache .gradle .direnv .zig-cache zig-out"
	).split(" "),
);
/** Folders a tool usually fills in a checkout, and people put things in too: what matters inside is named. */
const OFTEN_MADE = new Set(["build", "dist", "out", "coverage"]);
/** Names that usually hold something written by hand, or that can't be made again. */
const NOTABLE = [".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "id_rsa", "id_ed25519", "*.sqlite", "*.db"];
const notable = new RegExp(`^(${NOTABLE.map((each) => each.replaceAll(".", "\\.").replaceAll("*", ".*")).join("|")})$`);
/** More plain files than this in one folder are one line. */
const FILES_EACH = 20;
/** More generated folders than this with one name are one line. */
const FOLDERS_EACH = 3;
/** Notable files named inside one ignored folder. */
const HELD_EACH = 20;

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1)!;
const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** The notable files anywhere below `folder` of `dir`, but for tool-made folders'. */
async function heldIn(env: ExecutionEnv, dir: string, folder: string, context: Context): Promise<string> {
	const either = (names: Iterable<string>) => [...names].flatMap((name) => ["-o", "-name", name]).slice(1);
	// Not the folder itself, whatever its name.
	const skipped = ["-mindepth", "1", "(", ...either(TOOL_MADE), ")", "-prune"];
	const wanted = ["!", "-type", "d", "(", ...either(NOTABLE), ")", "-print0"];
	// 1: a folder couldn't be read, and the rest was.
	const out = await run(env, dir, ["find", `./${folder}`, ...skipped, "-o", ...wanted], context, 60, [0, 1]);
	const found = out
		.split("\0")
		.flatMap((path) => (path === "" ? [] : [path.slice(2).replace("//", "/")]))
		.sort();
	const more = found.length - HELD_EACH;
	if (more > 0) return `${found.slice(0, HELD_EACH).join(", ")} and ${more} more`;
	return found.join(", ");
}

/**
 * `paths` of `dir` (a folder's ends in `/`) as lines, what matters first: notable files, other files, folders (each
 * naming the notable files it holds), then generated folders. `checkout`: whether `dir` is a repository's, where a
 * build folder is a tool's; beside the repositories it is a folder like any other.
 */
async function shown(
	env: ExecutionEnv,
	dir: string,
	paths: readonly string[],
	context: Context,
	checkout = true,
): Promise<string[]> {
	const files = paths.filter((path) => !path.endsWith("/")).sort();
	const folders = paths.filter((path) => path.endsWith("/")).sort();
	const important = files.filter((path) => notable.test(nameOf(path)));
	const plain = files.filter((path) => !notable.test(nameOf(path)));
	const grouped = [...Map.groupBy(plain, parentOf)].flatMap(([parent, each]) =>
		each.length > FILES_EACH ? [`${parent || "./"}: ${each.length} files, such as ${each[0]}`] : each,
	);
	const made = folders.filter((path) => TOOL_MADE.has(nameOf(path)));
	const generated = [...Map.groupBy(made, nameOf)].flatMap(([name, each]) =>
		each.length > FOLDERS_EACH ? [`every ${name}/ (generated)`] : each.map((path) => `${path} (generated)`),
	);
	const other = await Promise.all(
		folders
			.filter((path) => !TOOL_MADE.has(nameOf(path)))
			.map(async (path) => {
				const held = await heldIn(env, dir, path, context);
				const notes = [
					...(checkout && OFTEN_MADE.has(nameOf(path)) ? ["generated"] : []),
					...(held === "" ? [] : [`holds ${held}`]),
				];
				return notes.length === 0 ? path : `${path} (${notes.join(", ")})`;
			}),
	);
	return [...important, ...grouped, ...other, ...generated.sort()];
}

/** The ignored files and folders of the checkout `dir`: a folder ignored whole is one path. */
export async function ignoredIn(env: ExecutionEnv, dir: string, context: Context): Promise<string[]> {
	const colocated = await env.exists(`${dir}/.git`, context);
	let git = ["git"];
	if (!(colocated.ok && colocated.value)) {
		const root = (await jj(env, dir, ["git", "root"], context)).trim();
		// No index of this checkout's: an empty one, so only the ignore rules say what is ignored.
		git = ["env", `GIT_INDEX_FILE=${root}/pi-tasks-no-index`, "git", `--git-dir=${root}`, "--work-tree=."];
	}
	const listing = ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"];
	const out = await run(env, dir, [...git, ...listing], context);
	let paths = out.split("\0").filter((path) => path !== "" && !path.startsWith(".jj/"));
	if (git.length > 1) {
		const tracked = new Set(lines(await jj(env, dir, ["file", "list"], context)));
		paths = paths.filter((path) => !tracked.has(path));
	}
	// git also names a folder that only holds ignored ones: what is listed below it says the same.
	const ignored = paths.filter((path) => !(path.endsWith("/") && paths.some((b) => b !== path && b.startsWith(path))));
	return shown(env, dir, ignored, context);
}

/** The untracked files `jj status` names, as lines. */
export function untrackedIn(env: ExecutionEnv, dir: string, status: readonly string[], context: Context) {
	const start = status.indexOf("Untracked paths:");
	const paths = start < 0 ? [] : status.slice(start + 1).flatMap((l) => (l.startsWith("? ") ? [l.slice(2)] : []));
	return shown(env, dir, paths, context);
}

/** What the task's folder holds beside its repositories. */
export async function othersIn(
	env: ExecutionEnv,
	folder: string,
	repos: readonly { readonly name: string }[],
	context: Context,
): Promise<string[]> {
	const listed = await env.listDir(folder, context);
	if (!listed.ok) {
		if (listed.error.code === "not_found") return [];
		throw refused(`${folder}: ${listed.error.message}`);
	}
	const known = new Set([MARKER, ".DS_Store", ...repos.map((repo) => repo.name)]);
	const paths = listed.value.flatMap(({ name, kind }) =>
		known.has(name) ? [] : [kind === "directory" ? `${name}/` : name],
	);
	return shown(env, folder, paths, context, false);
}

/**
 * The repositories inside the checkout `dir`, at any depth: jj leaves them out of its commits and git's ignore rules
 * don't name them, so nothing else tells of the commits in them. Not those in folders only tools fill.
 */
export async function nestedIn(env: ExecutionEnv, dir: string, context: Context): Promise<string[]> {
	const either = (names: Iterable<string>) => [...names].flatMap((name) => ["-o", "-name", name]).slice(1);
	const argv = ["find", ".", "(", ...either(TOOL_MADE), ")", "-prune", "-o"];
	// The checkout's own `.git` and `.jj` are not inside it.
	const own = ["!", "-path", "./.git", "!", "-path", "./.jj"];
	const found = ["(", ...either([".git", ".jj"]), ")", "-prune", ...own, "-print0"];
	const out = await run(env, dir, [...argv, ...found], context, 60, [0, 1]);
	const repos = out.split("\0").flatMap((path) => (path === "" ? [] : [parentOf(path.slice(2))]));
	return [...new Set(repos)].sort();
}
