// What jj prints, read. Pure text in, values out.

import { type ChangedFile, type FileStatus, NEW_FOLDER_FILES, type NewFolder } from "@earendil-works/pi-roam/v1/vcs";

/** The template of `jj diff -T`: status, path before, path after, per file, in the order `--git` prints them. */
export const ENTRY_TEMPLATE = 'status ++ "\\0" ++ source.path() ++ "\\0" ++ target.path() ++ "\\0"';

export type Entry = { readonly status: FileStatus; readonly previous: string; readonly path: string };

const STATUS: Readonly<Record<string, FileStatus>> = {
	added: "added",
	modified: "modified",
	removed: "deleted",
	renamed: "renamed",
	copied: "copied",
};

export function entries(stdout: string): Entry[] {
	const parts = stdout.split("\0");
	const found: Entry[] = [];
	for (let at = 0; at + 2 < parts.length; at += 3)
		found.push({ status: STATUS[parts[at]!] ?? "modified", previous: parts[at + 1]!, path: parts[at + 2]! });
	return found;
}

/**
 * The changed files of `list`, their line counts and binariness read from `patch` (`jj diff --git` of the same range:
 * one section per entry, in the same order). A file past a cut patch counts 0.
 */
export function changedFiles(list: readonly Entry[], patch: string): ChangedFile[] {
	const sections = patch.split(/^diff --git /m).slice(1);
	return list.map(({ status, previous, path }, index): ChangedFile => {
		let additions = 0;
		let deletions = 0;
		let binary = false;
		let hunks = false;
		for (const line of (sections[index] ?? "").split("\n")) {
			if (line.startsWith("@@")) hunks = true;
			else if (!hunks) binary ||= line.startsWith("Binary files ");
			else if (line.startsWith("+")) additions++;
			else if (line.startsWith("-")) deletions++;
		}
		const file: ChangedFile = { path, status, additions, deletions, binary };
		return status === "renamed" || status === "copied" ? { ...file, previous } : file;
	});
}

/** The folders under `within` holding at least `NEW_FOLDER_FILES` files, all added, shallowest first. */
export function folderCandidates(files: readonly ChangedFile[], within: string | undefined): Map<string, number> {
	const added = new Map<string, number>();
	const touched = new Set<string>();
	const skip = within === undefined ? 0 : within.split("/").length;
	for (const file of files) {
		const parts = file.path.split("/");
		for (let depth = skip + 1; depth < parts.length; depth++) {
			const folder = parts.slice(0, depth).join("/");
			if (file.status === "added") added.set(folder, (added.get(folder) ?? 0) + 1);
			else touched.add(folder);
		}
	}
	const found = [...added].filter(([folder, count]) => count >= NEW_FOLDER_FILES && !touched.has(folder));
	return new Map(found.sort(([a], [b]) => a.length - b.length));
}

/**
 * `files` with the new folders standing for theirs: the topmost candidates no path of `before` is under, each narrowed
 * to the innermost candidate holding the same files.
 */
export function grouped(
	files: readonly ChangedFile[],
	candidates: ReadonlyMap<string, number>,
	before: readonly string[],
): { readonly files: ChangedFile[]; readonly folders: NewFolder[] } {
	const folders: NewFolder[] = [];
	const under = (path: string) => folders.some((folder) => path.startsWith(`${folder.path}/`));
	for (const [folder, count] of candidates) {
		if (under(folder) || before.some((path) => path.startsWith(`${folder}/`))) continue;
		let inner = folder;
		for (const [path, n] of candidates) if (n === count && path.startsWith(`${inner}/`)) inner = path;
		folders.push({ path: inner, files: count });
	}
	folders.sort((a, b) => (a.path < b.path ? -1 : 1));
	return { files: files.filter((file) => !under(file.path)), folders };
}
