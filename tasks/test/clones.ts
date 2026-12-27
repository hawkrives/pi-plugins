// Clones for the tests, each with a remote.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The server's jj and git, and this test's, act as nobody in particular.
process.env.JJ_CONFIG = "/dev/null";
process.env.JJ_USER = "Test";
process.env.JJ_EMAIL = "test@example.com";
process.env.GIT_CONFIG_GLOBAL = "/dev/null";

export const sh = (cwd: string, program: string, ...args: string[]) =>
	execFileSync(program, args, { cwd, stdio: "pipe", encoding: "utf8" });

/** A git clone named `name` in `dir`, with a remote holding `main`. */
export function clone(dir: string, name: string): string {
	const work = join(dir, "clones", name);
	mkdirSync(work, { recursive: true });
	const remote = join(dir, "remotes", `${name}.git`);
	sh(dir, "git", "init", "--bare", "-b", "main", remote);
	const git = (...args: string[]) => sh(work, "git", "-c", "user.name=T", "-c", "user.email=t@e.com", ...args);
	git("init", "-b", "main");
	writeFileSync(join(work, "AGENTS.md"), `Rules of ${name}.\n`);
	mkdirSync(join(work, ".agents/skills/release"), { recursive: true });
	const skill = `---\nname: release-${name}\ndescription: Releases ${name}\n---\nSteps.\n`;
	writeFileSync(join(work, ".agents/skills/release/SKILL.md"), skill);
	git("add", ".");
	git("commit", "-m", "base");
	git("remote", "add", "origin", remote);
	git("push", "-u", "origin", "main");
	git("remote", "set-head", "origin", "main");
	return work;
}
