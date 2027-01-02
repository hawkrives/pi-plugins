// Keeping and undoing changes in real repositories.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { type Program, repositoryAt } from "../vcs.ts";

const ME = { JJ_USER: "T", JJ_EMAIL: "t@example.com", JJ_CONFIG: "/dev/null", GIT_CONFIG_GLOBAL: "/dev/null" };
const GIT = { GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "T" };
const env = { ...process.env, ...ME, ...GIT, GIT_COMMITTER_EMAIL: "t@example.com" };
const made: string[] = [];
after(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

type Kind = "git" | "jj" | "jj with git" | "jj workspace";

function repository(kind: Kind) {
	const top = realpathSync(mkdtempSync(join(tmpdir(), "pi-autoresearch-vcs-")));
	made.push(top);
	let dir = join(top, "repo");
	mkdirSync(dir);
	const sh = (program: string, ...args: string[]) =>
		execFileSync(program, args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	if (kind === "git") sh("git", "init", "-q", "-b", "main");
	else sh("jj", "git", "init", kind === "jj" ? "--no-colocate" : "--colocate");
	const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
	write("code", "one\n");
	write("old", "old\n");
	write(".gitignore", "ignored\n");
	if (kind === "git") {
		sh("git", "add", "-A");
		sh("git", "commit", "-qm", "base");
	} else sh("jj", "commit", "-m", "base");
	if (kind === "jj workspace") {
		sh("jj", "workspace", "add", "-r", "@-", join(top, "second"));
		dir = join(top, "second");
	}
	const program: Program = async ([name, ...args], cwd) => {
		const { status, stdout, stderr } = spawnSync(name!, args, { cwd: cwd ?? dir, env, encoding: "utf8" });
		return { code: status ?? 127, out: stdout ?? "", err: stderr ?? "" };
	};
	return {
		dir,
		sh,
		write,
		program,
		read: (file: string) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : undefined),
		subjects: () =>
			(kind === "git"
				? sh("git", "log", "--format=%s")
				: sh("jj", "log", "--no-graph", "-r", "::@- ~ root()", "-T", 'description.first_line() ++ "\n"')
			).split("\n"),
	};
}

for (const kind of ["git", "jj", "jj with git", "jj workspace"] as const) {
	test(`${kind}: a kept change is one commit, without what the script left behind`, async () => {
		const r = repository(kind);
		r.write("ignored", "mine");
		const repo = await repositoryAt(r.program);
		assert.equal(repo.root, r.dir);
		await repo.begin("make it fast");
		assert.equal(await repo.record("none"), undefined);

		r.write("code", "two\n");
		r.write("new", "new\n");
		rmSync(join(r.dir, "old"));
		const attempt = await repo.record("attempt");
		assert.ok(attempt);
		r.write("code", "spoilt\n");
		r.write("leftover", "x");
		const commit = await repo.keep(attempt, "Run 1: faster\n\nseconds: 10 to 8");
		assert.match(commit, /^[0-9a-f]{12}$/);
		assert.deepEqual(["code", "new", "old", "leftover", "ignored"].map(r.read), [
			"two\n",
			"new\n",
			undefined,
			undefined,
			"mine",
		]);
		assert.deepEqual(r.subjects(), ["Run 1: faster", "base"]);
		assert.equal(await repo.record("none"), undefined);
	});

	test(`${kind}: a discarded change is undone, and can be brought back`, async () => {
		const r = repository(kind);
		const repo = await repositoryAt(r.program);
		await repo.begin("make it fast");
		r.write("code", "two\n");
		r.write("new", "new\n");
		rmSync(join(r.dir, "old"));
		const attempt = (await repo.record("attempt"))!;
		r.write("leftover", "x");
		await repo.undo();
		const files = () => ["code", "new", "old", "leftover"].map(r.read);
		assert.deepEqual(files(), ["one\n", undefined, "old\n", undefined]);
		assert.deepEqual(r.subjects(), ["base"]);
		r.sh("bash", "-c", repo.bringBack(attempt));
		assert.deepEqual(files(), ["two\n", "new\n", undefined, undefined]);
	});

	test(`${kind}: it doesn't begin on work that isn't committed`, async () => {
		const r = repository(kind);
		r.write("new", "mine");
		const repo = await repositoryAt(r.program);
		await assert.rejects(repo.checkClean(), /changes that aren't committed/);
		assert.equal(r.read("new"), "mine");
	});
}

test("jj: the description of a planned empty change is kept", async () => {
	const r = repository("jj");
	r.sh("jj", "describe", "-m", "planned");
	const repo = await repositoryAt(r.program);
	await repo.checkClean();
	await repo.begin("x");
	r.write("code", "two\n");
	await repo.keep((await repo.record("attempt"))!, "Run 1");
	assert.deepEqual(r.subjects(), ["Run 1", "planned", "base"]);
});

test("jj: a file it leaves out as too large is told before the run", async () => {
	const r = repository("jj");
	const repo = await repositoryAt(r.program);
	r.write("big", "x".repeat(2_000_000));
	await assert.rejects(repo.record("attempt"), /big/);
});

test("git: it works on a branch of its own, and stays on one it is on", async () => {
	const r = repository("git");
	r.sh("git", "branch", "autoresearch/make-it-fast");
	const repo = await repositoryAt(r.program);
	assert.equal(await repo.begin("Make it *fast*!"), "autoresearch/make-it-fast-2");
	assert.equal(r.sh("git", "branch", "--show-current"), "autoresearch/make-it-fast-2");
	assert.equal(await repo.begin("something else"), "autoresearch/make-it-fast-2");
	assert.equal(r.subjects().length, 1);
});

test("git: a hook that refuses the commit says why", async () => {
	const r = repository("git");
	const hook = join(r.dir, ".git/hooks/pre-commit");
	mkdirSync(join(r.dir, ".git/hooks"), { recursive: true });
	writeFileSync(hook, "#!/bin/sh\necho lint failed\nexit 1\n");
	chmodSync(hook, 0o755);
	const repo = await repositoryAt(r.program);
	r.write("code", "two\n");
	const attempt = (await repo.record("attempt"))!;
	await assert.rejects(repo.keep(attempt, "Run 1"), /lint failed/);
});

test("a folder in no repository is refused", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-autoresearch-none-")));
	made.push(dir);
	const program: Program = async ([name, ...args], cwd) => {
		const { status, stdout, stderr } = spawnSync(name!, args, { cwd: cwd ?? dir, env, encoding: "utf8" });
		return { code: status ?? 127, out: stdout ?? "", err: stderr ?? "" };
	};
	await assert.rejects(repositoryAt(program), /no jj or git repository/);
});
