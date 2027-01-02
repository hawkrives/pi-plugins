// A clone whose remotes read as GitHub's, reached through an `ssh` that stays on this device, and a `gh` that answers
// for its pull requests.

import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sh } from "./clones.ts";

/** Points the clone `work` at `project` on github.com by the remote `name`, which is the bare `remotes/<bare>.git`. */
export function onGitHub(dir: string, work: string, name: string, project: string, bare: string): void {
	const served = join(dir, "ssh-root");
	mkdirSync(join(served, project, ".."), { recursive: true });
	symlinkSync(join(dir, "remotes", `${bare}.git`), join(served, `${project}.git`));
	const ssh = join(dir, "ssh");
	// Its last argument is the command for the other side, such as git-upload-pack 'o/api.git'.
	writeFileSync(ssh, `#!/bin/sh\ncd '${served}' || exit 1\nfor last; do :; done\neval "$last"\n`, { mode: 0o755 });
	sh(work, "git", "config", "core.sshCommand", ssh);
	sh(work, "git", "config", "ssh.variant", "simple");
	const known = sh(work, "git", "remote").split("\n").includes(name);
	sh(work, "git", "remote", known ? "set-url" : "add", name, `git@github.com:${project}.git`);
}

export type Pull = { project: string; number: number; branch: string; head?: string; author: string; title: string };

/** Puts a fake `gh` first on PATH, signed in to github.com as `me`. */
export function fakeGh(dir: string, pulls: readonly Pull[]): void {
	const bin = join(dir, "bin");
	mkdirSync(bin, { recursive: true });
	const script = `#!${process.execPath}
const pulls = ${JSON.stringify(pulls)};
const args = process.argv.slice(2);
const say = (value) => { process.stdout.write(typeof value === "string" ? value : JSON.stringify(value)); process.exit(0); };
if (args[0] === "auth") say("token\\n");
const path = args.at(-1);
if (path === "user") say({ login: "me" });
const pull = pulls.find((each) => path === "repos/" + each.project + "/pulls/" + each.number);
if (pull === undefined) { process.stderr.write("HTTP 404: Not Found\\n"); process.exit(1); }
say({ title: pull.title, state: "open", merged_at: null, user: { login: pull.author },
	head: { ref: pull.branch, repo: { full_name: pull.head ?? pull.project } } });
`;
	writeFileSync(join(bin, "gh"), script);
	chmodSync(join(bin, "gh"), 0o755);
	process.env.PATH = `${bin}:${process.env.PATH}`;
}

/** Puts a fake `glab` first on PATH, signed in to gitlab.com, with one merge request from a fork. */
export function fakeGlab(dir: string): void {
	const bin = join(dir, "bin");
	mkdirSync(bin, { recursive: true });
	const script = `#!${process.execPath}
const args = process.argv.slice(2);
const say = (value) => { process.stdout.write(typeof value === "string" ? value : JSON.stringify(value)); process.exit(0); };
if (args[0] === "config") say("token\\n");
const path = args.at(-1);
if (path === "user") say({ username: "me" });
if (path === "projects/group%2Fweb/merge_requests/3") say({ title: "From a fork", state: "merged", source_branch: "fix",
	source_project_id: 2, target_project_id: 1, author: { username: "me" } });
if (path === "projects/2") say({ path_with_namespace: "me/web" });
process.stderr.write("404 Not Found\\n");
process.exit(1);
`;
	writeFileSync(join(bin, "glab"), script);
	chmodSync(join(bin, "glab"), 0o755);
	process.env.PATH = `${bin}:${process.env.PATH}`;
}
