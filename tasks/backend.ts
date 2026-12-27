// A task's folder as one repository in the Changes tab. Each repository in it is read by its own backend (jj's); this one
// puts their revisions in one list and their files under their folders' names. The list is what a range means: the
// uncommitted changes of every repository as one entry, then each repository's commits, in the marker's order.

import { type Context, type FolderPath, invalid } from "@earendil-works/pi-roam/v1";
import { type ExecutionEnv, placedFolder } from "@earendil-works/pi-roam/v1/server";
import type { VcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import { FILES_MAX, type Revision, STACK_MAX, type VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import { type Marked, readMarker } from "./marker.ts";
import { refused } from "./run.ts";

/** Every repository's uncommitted changes, as one entry. */
export const WORKING = "working";

const NAME = "tasks";

/** The part of `range` in the repository at `index` of `names`, whose own revisions are `own`, newest first. */
export function ownRange(
	names: readonly string[],
	index: number,
	own: readonly Revision[],
	range: VcsRange,
): VcsRange | undefined {
	/** An end's place in the whole list: its repository (-1: the uncommitted changes, before them all) and own id. */
	const placeOf = (end: string) => {
		if (end === WORKING) return { at: -1, id: undefined };
		const cut = end.indexOf(":");
		const at = names.indexOf(end.slice(0, Math.max(cut, 0)));
		if (at < 0) throw invalid("args", `tasks: ${end} is no revision of this task`);
		return { at, id: end.slice(cut + 1) };
	};
	const from = placeOf(range.from);
	const to = placeOf(range.to);
	const working = to.at === -1 ? own.find((revision) => revision.kind === "working")?.revision : undefined;
	const commits = own.filter((revision) => revision.kind === "commit").map((revision) => revision.revision);
	const some = to.at <= index && from.at >= index;
	const newest = some ? (to.at === index ? to.id : commits[0]) : undefined;
	const oldest = some ? (from.at === index ? from.id : commits.at(-1)) : undefined;
	const first = oldest ?? working;
	const last = working ?? newest;
	return first === undefined || last === undefined ? undefined : { from: first, to: last };
}

/** The backend over `backends`, read at each call: every other one there is. */
export function taskBackend(backends: () => readonly VcsBackend[]): VcsBackend {
	const markerAt = async (env: ExecutionEnv, root: FolderPath, context: Context): Promise<Marked> => {
		const marked = await readMarker(env, root, context);
		if (marked === undefined) throw refused(`${root} is no task's folder now`);
		return marked;
	};
	/** Repository `name`'s own backend and root. */
	const repoAt = async (env: ExecutionEnv, root: FolderPath, name: string, context: Context) => {
		const placed = await placedFolder(env, `${root}/${name}`, context);
		if (!placed.ok) throw refused(`${root}/${name} can't be read`);
		// A link in the repository's place could lead out of the folder a person may read.
		const real = await env.canonicalPath(placed.value, context);
		const realRoot = await env.canonicalPath(root, context);
		if (!real.ok || !realRoot.ok || real.value !== `${realRoot.value}/${name}`) {
			throw refused(`${root}/${name} leads out of the task's folder`);
		}
		const ordered = backends()
			.filter((backend) => backend.name !== NAME)
			.sort((a, b) => b.priority - a.priority);
		for (const backend of ordered) {
			const own = await backend.root(env, placed.value, context);
			if (own === placed.value) return { backend, root: own };
		}
		throw refused(`${root}/${name} is no repository now`);
	};
	/** `range` in repository `name`: its backend, its root and its own range; none where the range has none of it. */
	const within = async (
		env: ExecutionEnv,
		root: FolderPath,
		names: readonly string[],
		name: string,
		range: VcsRange,
		context: Context,
	) => {
		const repo = await repoAt(env, root, name, context);
		const { revisions } = await repo.backend.stack(env, repo.root, context);
		const own = ownRange(names, names.indexOf(name), revisions, range);
		return own === undefined ? undefined : { ...repo, range: own };
	};

	return {
		name: NAME,
		// Above jj's 10: a task's folder may lie inside another repository, such as a home folder's.
		priority: 100,
		root: async (env, folder, context) =>
			(await readMarker(env, folder, context)) === undefined ? undefined : folder,

		stack: async (env, root, context) => {
			const marked = await markerAt(env, root, context);
			const stacks = await Promise.all(
				marked.repos.map(async ({ name }) => {
					const repo = await repoAt(env, root, name, context);
					return { name, ...(await repo.backend.stack(env, repo.root, context)) };
				}),
			);
			const working = stacks.flatMap(({ revisions }) => revisions.filter(({ kind }) => kind === "working"))[0];
			const commits = stacks.flatMap(({ name, revisions }) =>
				revisions
					.filter(({ kind }) => kind === "commit")
					.map((each) => ({
						...each,
						revision: `${name}:${each.revision}`,
						title: `${name}: ${each.title}`.slice(0, 500),
					})),
			);
			const bases = new Set(stacks.flatMap(({ base }) => (base === null ? [] : [base.name])));
			const branches = new Set(stacks.map(({ branch }) => branch));
			return {
				root,
				backend: NAME,
				branch: branches.size === 1 ? [...branches][0]! : marked.task.slice(0, 300),
				// Each repository has its own: the name is for people, and a range never reaches it.
				base: bases.size === 0 ? null : { name: [...bases].join(", ").slice(0, 300), revision: "base" },
				revisions: [...(working === undefined ? [] : [{ ...working, revision: WORKING }]), ...commits].slice(
					0,
					STACK_MAX,
				),
				cut: commits.length >= STACK_MAX || stacks.some(({ cut }) => cut),
			};
		},

		files: async (env, root, range, folder, context) => {
			const names = (await markerAt(env, root, context)).repos.map(({ name }) => name);
			const wanted = names.filter((name) => folder === undefined || folder.startsWith(`${name}/`));
			const read = await Promise.all(
				wanted.map(async (name) => {
					const repo = await within(env, root, names, name, range, context);
					if (repo === undefined) return { files: [], folders: [], cut: false };
					const below = folder?.slice(name.length + 1);
					const { files, folders, cut } = await repo.backend.files(env, repo.root, repo.range, below, context);
					return {
						files: files.map(({ previous, ...file }) => ({
							...file,
							path: `${name}/${file.path}`,
							...(previous === undefined ? {} : { previous: `${name}/${previous}` }),
						})),
						folders: folders.map((each) => ({ ...each, path: `${name}/${each.path}` })),
						cut,
					};
				}),
			);
			const files = read.flatMap((each) => each.files).sort(byPath);
			const folders = read.flatMap((each) => each.folders).sort(byPath);
			return {
				files: files.slice(0, FILES_MAX),
				folders: folders.slice(0, FILES_MAX),
				cut: files.length > FILES_MAX || folders.length > FILES_MAX || read.some(({ cut }) => cut),
			};
		},

		patch: async (env, root, range, file, full, context) => {
			const names = (await markerAt(env, root, context)).repos.map(({ name }) => name);
			const name = names.find((each) => file.path.startsWith(`${each}/`));
			const repo = name === undefined ? undefined : await within(env, root, names, name, range, context);
			if (name === undefined || repo === undefined) throw refused(`${file.path} isn't in this range`);
			const own = (path: string) => path.slice(name.length + 1);
			const previous = file.previous === undefined ? undefined : own(file.previous);
			return repo.backend.patch(env, repo.root, repo.range, { path: own(file.path), previous }, full, context);
		},
	};
}

function byPath(a: { readonly path: string }, b: { readonly path: string }): number {
	return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
