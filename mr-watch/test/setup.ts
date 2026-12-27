// The package under test and clones whose remotes read as a forge's.

import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clone, sh } from "../../tasks/test/clones.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The package with only the plugins the test needs. */
export async function packageIn(dir: string): Promise<string> {
	const to = join(dir, "package");
	const manifest = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
	const plugins = ["jj", "tasks", "mr-watch"];
	manifest.chord.plugins = plugins;
	manifest.exports = Object.fromEntries(
		Object.entries(manifest.exports).filter(([key]) => plugins.includes(key.split("/")[1]!)),
	);
	for (const name of plugins) await cp(join(ROOT, name), join(to, name), { recursive: true });
	writeFileSync(join(to, "package.json"), JSON.stringify(manifest));
	return to;
}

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
