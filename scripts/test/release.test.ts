import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { changelogEntry, unreleased } from "../changelog.ts";

test("a version is unreleased until a tag names it, and keeps its changelog entry as notes", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "pi-release-"));
	t.after(() => rmSync(dir, { recursive: true }));
	const write = (plugin: string, version: string, changelog: string) => {
		mkdirSync(join(dir, plugin), { recursive: true });
		writeFileSync(join(dir, plugin, "plugin.json"), JSON.stringify({ name: `a.${plugin}`, version }));
		writeFileSync(join(dir, plugin, "CHANGELOG.md"), `# Changelog\n\n${changelog}`);
	};
	writeFileSync(join(dir, "package.json"), JSON.stringify({ chord: { plugins: ["one", "two"] } }));
	write("one", "0.2.0", "## 0.2.0\n\n- New.\n\n## [0.1.0]\n\n- The start.\n");
	write("two", "0.1.0", "## [0.1.0]\n\n- By hand.\n");
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
	git("init", "--quiet");
	git("add", ".");
	git("commit", "--quiet", "--message", "Plugins");
	git("tag", "a.one@0.1.0");

	assert.deepEqual(unreleased(dir), [
		{ tag: "a.one@0.2.0", notes: "- New." },
		{ tag: "a.two@0.1.0", notes: "- By hand." },
	]);
	git("tag", "a.one@0.2.0");
	assert.deepEqual(unreleased(dir), [{ tag: "a.two@0.1.0", notes: "- By hand." }]);
	git("tag", "a.two@0.1.0");
	assert.deepEqual(unreleased(dir), []);
});

// A version without one would stop every release on main.
test("each plugin's changelog has an entry for its version", () => {
	const repository = fileURLToPath(new URL("../../", import.meta.url));
	const read = (file: string) => readFileSync(join(repository, file), "utf8");
	for (const plugin of JSON.parse(read("package.json")).chord.plugins) {
		const { version } = JSON.parse(read(`${plugin}/plugin.json`));
		assert.notEqual(changelogEntry(read(`${plugin}/CHANGELOG.md`), version), "", plugin);
	}
});
