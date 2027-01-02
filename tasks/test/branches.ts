// A clone whose remote has branches beside the default one, made by someone else, as a pull request's would be.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { clone, sh } from "./clones.ts";

const git = (cwd: string, ...args: string[]) =>
	sh(cwd, "git", "-c", "user.name=O", "-c", "user.email=o@e.com", ...args);

/** Adds a commit that writes `file` to the remote's branch `branch`, made from `main` when it isn't there. */
export function push(dir: string, name: string, branch: string, file: string): void {
	const other = join(dir, "others", `${name}-${branch}-${file}`);
	sh(dir, "git", "clone", "-q", join(dir, "remotes", `${name}.git`), other);
	const known = git(other, "branch", "-r", "--list", `origin/${branch}`).trim() !== "";
	git(other, "switch", "-q", ...(known ? [branch] : ["-c", branch]));
	writeFileSync(join(other, file), `${file}\n`);
	git(other, "add", file);
	git(other, "commit", "-qm", file);
	git(other, "push", "-q", "origin", branch);
}

/** What the remote's branches are at. */
export const remoteBranches = (dir: string, name: string) =>
	sh(
		dir,
		"git",
		`--git-dir=${join(dir, "remotes", `${name}.git`)}`,
		"for-each-ref",
		"--format=%(refname) %(objectname)",
	);

/**
 * A clone named `name` with the branches `feat` and `other` on its remote and a branch of the person's own, `mine`.
 * `kind`: one that only git knows yet, or one of jj's with no git beside it.
 */
export function branched(dir: string, name: string, kind: "git" | "jj"): string {
	const work = clone(dir, name);
	git(work, "branch", "mine");
	push(dir, name, "feat", "feat");
	push(dir, name, "other", "other");
	if (kind === "git") return work;
	const source = join(dir, "clones", `${name}-jj`);
	sh(dir, "jj", "git", "clone", "--no-colocate", join(dir, "remotes", `${name}.git`), source);
	return source;
}
