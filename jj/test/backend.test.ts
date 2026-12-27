import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as background } from "@earendil-works/chord/context";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import type { FolderPath } from "@earendil-works/pi-roam/v1";
import { JJ_BACKEND, WORKING } from "../backend.ts";

process.env.JJ_CONFIG = "/dev/null";
process.env.JJ_USER = "Test";
process.env.JJ_EMAIL = "test@example.com";

test("stack, files and patches of a jj repository", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-jj-")));
	const jj = (...args: string[]) => execFileSync("jj", args, { cwd: dir, stdio: "pipe" });
	const write = (path: string, text: string) => writeFileSync(join(dir, path), text);
	try {
		jj("git", "init", "--no-colocate", ".");
		write("f", "a\nb\nc\nd\n");
		write("bin", "\0\x01");
		jj("commit", "-m", "base");
		jj("bookmark", "create", "main", "-r", "@-");
		renameSync(join(dir, "f"), join(dir, "g"));
		write("g", "a\nb\nc\nd\ne\n");
		rmSync(join(dir, "bin"));
		jj("commit", "-m", "second");
		write("n w", "x\n");
		mkdirSync(join(dir, "gen"));
		for (let i = 0; i < 100; i++) write(`gen/${i}`, "y\n");

		const env = new NodeExecutionEnv({ cwd: dir });
		const root = await JJ_BACKEND.root(env, dir as FolderPath, background);
		assert.ok(root);
		const stack = await JJ_BACKEND.stack(env, root, background);
		assert.equal(stack.base?.name, "main");
		assert.deepEqual(
			stack.revisions.map((r) => [r.kind, r.title]),
			[
				["working", ""],
				["commit", "second"],
			],
		);
		const second = stack.revisions[1]!.revision;

		const working = await JJ_BACKEND.files(env, root, { from: WORKING, to: WORKING }, undefined, background);
		assert.deepEqual(working.folders, [{ path: "gen", files: 100 }]);
		assert.deepEqual(working.files, [{ path: "n w", status: "added", additions: 1, deletions: 0, binary: false }]);
		const inside = await JJ_BACKEND.files(env, root, { from: WORKING, to: WORKING }, "gen", background);
		assert.equal(inside.files.length, 100);

		const all = await JJ_BACKEND.files(env, root, { from: second, to: WORKING }, undefined, background);
		assert.deepEqual(
			all.files.map((f) => [f.path, f.status, f.previous, f.additions, f.binary]),
			[
				["bin", "deleted", undefined, 0, true],
				["g", "renamed", "f", 1, false],
				["n w", "added", undefined, 1, false],
			],
		);
		const patch = await JJ_BACKEND.patch(
			env,
			root,
			{ from: second, to: second },
			{ path: "g", previous: "f" },
			false,
			background,
		);
		assert.match(patch.text, /rename from f\nrename to g[\s\S]*\n\+e\n/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
