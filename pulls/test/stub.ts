// Stands in for `gh` and `glab`: answers as the real ones did when the answers were recorded, and never the network.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RECORDED = fileURLToPath(new URL("./recorded/", import.meta.url));

export const PULL = "https://github.com/jj-vcs/jj/pull/10982";
export const ISSUE = "https://github.com/jj-vcs/jj/issues/11052";
export const MERGE = "https://gitlab.com/gitlab-org/cli/-/merge_requests/4898";
export const GITLAB_ISSUE = "https://gitlab.com/gitlab-org/cli/-/issues/8792";

/**
 * Puts them first on PATH. `asked` lists the arguments of every call so far, `done` those that did something, and
 * `change` alters what is answered about one from then on, and `changeOnceDone` from when something is next done.
 */
export function recordedForge(dir: string) {
	const bin = join(dir, "bin");
	const calls = join(dir, "calls");
	const changed = join(dir, "changed/");
	mkdirSync(bin, { recursive: true });
	mkdirSync(changed, { recursive: true });
	for (const program of ["gh", "glab"]) {
		const values = { PROGRAM: program, RECORDED, CHANGED: changed, CALLS: calls };
		const given = Object.entries(values).map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`);
		writeFileSync(join(bin, program), `#!${process.execPath}\n${given.join("\n")}\n${SCRIPT}`);
		chmodSync(join(bin, program), 0o755);
	}
	process.env.PATH = `${bin}:${process.env.PATH}`;
	// biome-ignore lint/suspicious/noExplicitAny: a forge's answer, as it was recorded
	type Alter = (project: any) => void;
	const write = (name: string, alter: Alter, ending: string) => {
		const answer = JSON.parse(readFileSync(join(RECORDED, `${name}.json`), "utf8"));
		alter(answer.data.m0);
		writeFileSync(join(changed, `${name}.json${ending}`), JSON.stringify(answer));
	};
	const asked = () =>
		existsSync(calls)
			? readFileSync(calls, "utf8")
					.trim()
					.split("\n")
					.map((line): string[] => JSON.parse(line))
			: [];
	return {
		asked,
		done: () => asked().filter((args) => args.includes("--method")),
		change: (name: string, alter: Alter) => write(name, alter, ""),
		changeOnceDone: (name: string, alter: Alter) => write(name, alter, ".next"),
	};
}

/** The programs themselves: CommonJS, as a file without an ending is read. */
const SCRIPT = `
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(CALLS, JSON.stringify([PROGRAM, ...args]) + "\\n");
const file = (name) => fs.readFileSync((fs.existsSync(CHANGED + name) ? CHANGED : RECORDED) + name, "utf8");
const say = (text) => { process.stdout.write(text); process.exit(0); };
const fail = (text) => { process.stderr.write(text + "\\n"); process.exit(1); };
const host = args[args.findIndex((arg) => arg === "--hostname" || arg === "--host") + 1];
const own = PROGRAM === "gh" ? "github.com" : "gitlab.com";
if (args[0] === "auth" || args[0] === "config") host === own ? say("a-token\\n") : fail("not logged in");
if (host !== own) fail("not logged in to " + host);
if (args.includes("--method")) {
	if (args.includes("body=refuse")) fail("gh: Forbidden (HTTP 403)");
	for (const next of fs.readdirSync(CHANGED).filter((name) => name.endsWith(".next"))) {
		fs.renameSync(CHANGED + next, CHANGED + next.slice(0, -".next".length));
	}
	say("{}");
}
const last = args.at(-1);
const answer = (name, me) => {
	const value = JSON.parse(file(name + ".json"));
	value.data.me = me;
	say(JSON.stringify(value));
};
if (last.startsWith("query=")) {
	const nothing = '{"data":{"me":{"login":"me","username":"me"},"m0":{"item":null}}}';
	if (PROGRAM === "gh") {
		if (last.includes("number: 10982")) answer("github-pull", { login: "me" });
		if (last.includes("number: 11052")) answer("github-issue", { login: "me" });
		say(nothing);
	}
	if (last.includes('issue(iid: "8792")')) answer("gitlab-issue", { username: "me" });
	if (last.includes('mergeRequest(iid: "4898")')) {
		answer(last.includes("headPipeline") ? "gitlab-merge-jobs" : "gitlab-merge", { username: "me" });
	}
	say(nothing);
}
if (/pulls\\/10982\\/files\\?.*page=1$/.test(last)) say(file("github-pull-files.json"));
if (/merge_requests\\/4898\\/diffs\\?.*page=1$/.test(last)) say(file("gitlab-merge-files.json"));
if (/actions\\/jobs\\/\\d+\\/logs$/.test(last)) {
	// What gh 2.108 says of a log with colours.
	if (!args.includes("--allow-escape-sequences")) {
		fail("the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway");
	}
	say(file("github-job.log"));
}
if (/jobs\\/\\d+\\/trace$/.test(last)) say("\\u001b[0KRunning\\u001b[0;m\\n\\u001b[31;1mERROR: Job failed: exit code 1\\u001b[0;m\\n");
fail("HTTP 404: Not Found");
`;
