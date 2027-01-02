// A repository with something to improve, and a session whose agent works in it.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { session, type World } from "../../backgrounding/test/world.ts";

export const PLUGIN = join(import.meta.dirname, "..");
export const TOOLS = "tools.natsume__autoresearch__tools__";

/** Prints what `size` holds as the metric; `broken` fails it. */
export const SCRIPT = `test ! -e broken || { echo it broke; exit 3; }
echo junk > junk
echo "METRIC bytes=$(cat size)"`;

export const START = { goal: "Make it small", metric: "bytes", unit: "B", better: "lower", script: SCRIPT };

// Who the commits are by, and no settings of whoever runs the tests. The agent's programs get them too.
Object.assign(process.env, {
	JJ_USER: "T",
	JJ_EMAIL: "t@example.com",
	JJ_CONFIG: "/dev/null",
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_AUTHOR_NAME: "T",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "T",
	GIT_COMMITTER_EMAIL: "t@example.com",
});

/** Makes a repository in the folder `dir`: `size` is 100. */
export function repositoryIn(dir: string, kind: "jj" | "git") {
	const sh = (program: string, ...args: string[]) =>
		execFileSync(program, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	writeFileSync(join(dir, "size"), "100");
	if (kind === "jj") {
		sh("jj", "git", "init", "--no-colocate");
		sh("jj", "commit", "-m", "base");
	} else {
		sh("git", "init", "-q", "-b", "main");
		sh("git", "add", "-A");
		sh("git", "commit", "-qm", "base");
	}
	return {
		dir: realpathSync(dir),
		sh,
		read: (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : undefined),
		write: (file: string, text: string) => writeFileSync(join(dir, file), text),
		subjects: () =>
			(kind === "git"
				? sh("git", "log", "--format=%s")
				: sh("jj", "log", "--no-graph", "-r", "::@- ~ root()", "-T", 'description.first_line() ++ "\n"')
			).split("\n"),
	};
}

/** What an agent's script does to try `size`, and measure it. */
export const attempt = (size: number | string, more: object = {}) =>
	`await tools.write({ path: "size", content: "${size}" });
	return await ${TOOLS}run(${JSON.stringify({ what: `Size ${size}`, ...more })});`;

export const start = (more: object = {}) => `return await ${TOOLS}start(${JSON.stringify({ ...START, ...more })});`;

/** Shell that holds the run of `size` until the file `go` is there, so that a test acts while it is measured. */
export const waitFor = (size: number, go: string) =>
	`if test "$(cat size)" = ${size}; then until test -e '${go}'; do sleep 0.1; done; fi`;

/** The value a script of the agent returned. */
export function answerOf(result: { readonly text: string } | undefined) {
	const text = result?.text ?? "";
	return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

export const inRepository = (w: World, dir: string): World => ({ ...w, dir });
export { session };
