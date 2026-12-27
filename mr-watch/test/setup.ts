// Clones whose remotes read as a forge's.

import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clone, sh } from "../../tasks/test/clones.ts";

/** A clone whose remote reads as `project` on `host`, reached through an `ssh` that stays on this device. */
export function forgeClone(dir: string, host: string, project: string): string {
	const name = project.split("/")[1]!;
	const work = clone(dir, name);
	const served = join(dir, "ssh-root");
	mkdirSync(join(served, project, ".."), { recursive: true });
	symlinkSync(join(dir, "remotes", `${name}.git`), join(served, `${project}.git`));
	const ssh = join(dir, "ssh");
	// Its last argument is the command for the other side, such as git-upload-pack 'o/api.git'.
	writeFileSync(ssh, `#!/bin/sh\ncd '${served}' || exit 1\nfor last; do :; done\neval "$last"\n`, { mode: 0o755 });
	sh(work, "git", "config", "core.sshCommand", ssh);
	sh(work, "git", "remote", "set-url", "origin", `git@${host}:${project}.git`);
	return work;
}

/** Commits `file` in the task's checkout, pushes it on `bookmark`, and answers the commit. */
export function push(folder: string, bookmark: string, file: string): string {
	writeFileSync(join(folder, file), `${file}\n`);
	sh(folder, "jj", "commit", "-m", `add ${file}`);
	sh(folder, "jj", "bookmark", "set", bookmark, "-r", "@-");
	sh(folder, "jj", "git", "push", "--bookmark", bookmark);
	return sh(folder, "jj", "log", "--no-graph", "-r", "@-", "-T", "commit_id").trim();
}
