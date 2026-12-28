// What finishing would delete, listed from real checkouts.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { blocks, type FinishReport, leftBy } from "../contract.ts";
import { othersIn } from "../files.ts";
import { addRepo, stateOf } from "../work.ts";
import { clone, sh } from "./clones.ts";

const write = (dir: string, ...paths: string[]) => {
	for (const path of paths) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), "x\n");
	}
};
const RULES = [".env*", "node_modules/", "__pycache__/", "local/", "*.log"];

for (const colocated of [true, false]) {
	const kind = colocated ? "a clone with git" : "a jj repository without git beside it";
	test(`lists ignored and other files of ${kind}, what matters first`, { timeout: 60_000 }, async () => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-tasks-files-")));
		try {
			const env = new NodeExecutionEnv({ cwd: dir });
			let source = clone(dir, "api");
			writeFileSync(join(source, ".gitignore"), `${RULES.join("\n")}\n`);
			sh(source, "git", "add", ".gitignore");
			sh(source, "git", "-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-m", "ignore");
			sh(source, "git", "push", "origin", "main");
			if (!colocated) {
				source = join(dir, "clones/plain");
				sh(dir, "jj", "git", "clone", "--no-colocate", join(dir, "remotes/api.git"), source);
			}
			const folder = join(dir, "tasks/t");
			mkdirSync(folder, { recursive: true });
			const repo = { name: "api", source, bookmark: "task/t" };
			await addRepo(env, folder, "t", repo, context);
			const state = () => stateOf(env, folder, "t", repo, context);
			assert.deepEqual(await state(), {
				name: "api",
				state: "clean",
				details: [],
				untracked: [],
				ignored: [],
				nested: [],
			});

			const checkout = join(folder, "api");
			write(checkout, "a.log", ".env", "node_modules/dep/.env", "node_modules/dep/index.js");
			write(checkout, "local/note", "local/deep/.env.local", "local/node_modules/x.pem");
			write(checkout, ...["a", "b", "c", "d"].map((each) => `${each}/__pycache__/x.pyc`));
			const found = await state();
			assert.equal(found.state, "clean", "ignored files alone don't block");
			assert.deepEqual(found.ignored, [
				".env",
				"a.log",
				"local/ (holds local/deep/.env.local)",
				"every __pycache__/ (generated)",
				"node_modules/ (generated)",
			]);

			const report: FinishReport = { repos: [found], others: [] };
			assert.ok(!blocks(report));
			assert.ok(leftBy(report).includes("api:ignored:.env"));

			write(folder, "notes.txt", "out/.env", "node_modules/y");
			assert.deepEqual(await othersIn(env, folder, [repo], context), [
				"notes.txt",
				"out/ (holds out/.env)",
				"node_modules/ (generated)",
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
}

for (const colocated of [true, false]) {
	const kind = colocated ? "a clone with git" : "a jj repository without git beside it";
	test(`a repository inside a checkout of ${kind} counts as work left`, { timeout: 60_000 }, async () => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-tasks-nested-")));
		try {
			const env = new NodeExecutionEnv({ cwd: dir });
			let source = clone(dir, "api");
			if (!colocated) {
				source = join(dir, "clones/plain");
				sh(dir, "jj", "git", "clone", "--no-colocate", join(dir, "remotes/api.git"), source);
			}
			const folder = join(dir, "tasks/t");
			mkdirSync(folder, { recursive: true });
			const repo = { name: "api", source, bookmark: "task/t" };
			await addRepo(env, folder, "t", repo, context);
			const checkout = join(folder, "api");
			write(checkout, "nested/f.txt", "sub/deep/jjrepo/g.txt", "node_modules/dep/index.js");
			sh(join(checkout, "nested"), "git", "init");
			sh(join(checkout, "sub/deep/jjrepo"), "jj", "git", "init");
			// One that a tool put where only tools write is its own business.
			sh(join(checkout, "node_modules/dep"), "git", "init");

			const found = await stateOf(env, folder, "t", repo, context);
			assert.deepEqual(found.nested, ["nested/", "sub/deep/jjrepo/"]);
			const report: FinishReport = { repos: [found], others: [] };
			assert.ok(blocks(report));
			assert.ok(leftBy(report).includes("api:nested:nested/"));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
}

test("names what matters in folders a tool usually fills", { timeout: 60_000 }, async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-tasks-built-")));
	try {
		const env = new NodeExecutionEnv({ cwd: dir });
		const source = clone(dir, "api");
		writeFileSync(join(source, ".git/info/exclude"), "build/\nout/\n", { flag: "a" });
		const folder = join(dir, "tasks/t");
		mkdirSync(folder, { recursive: true });
		const repo = { name: "api", source, bookmark: "task/t" };
		await addRepo(env, folder, "t", repo, context);
		write(join(folder, "api"), "build/.env", "out/report.md");
		const found = await stateOf(env, folder, "t", repo, context);
		assert.deepEqual(found.ignored, ["build/ (generated, holds build/.env)", "out/ (generated)"]);
		write(folder, "build/.env", "out/report.md");
		assert.deepEqual(await othersIn(env, folder, [repo], context), ["build/ (holds build/.env)", "out/"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
