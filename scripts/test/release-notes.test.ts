import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../release-notes.ts", import.meta.url));

const OLDER = "## [0.1.0]\n\n- The start.\n";

/** A repository where plugins one and two are committed at 0.1.0, and what the script says once one is at 0.2.0. */
function notesFor(t: TestContext, entry: string) {
	const dir = mkdtempSync(join(tmpdir(), "pi-release-notes-"));
	t.after(() => rmSync(dir, { recursive: true }));
	const write = (plugin: string, version: string, changelog: string) => {
		mkdirSync(join(dir, plugin), { recursive: true });
		writeFileSync(join(dir, plugin, "plugin.json"), JSON.stringify({ name: `a.${plugin}`, version }));
		writeFileSync(join(dir, plugin, "CHANGELOG.md"), `# Changelog\n\n${changelog}`);
	};
	writeFileSync(join(dir, "package.json"), JSON.stringify({ chord: { plugins: ["one", "two"] } }));
	write("one", "0.1.0", OLDER);
	write("two", "0.1.0", OLDER);
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
	git("init", "--quiet");
	git("add", ".");
	git("commit", "--quiet", "--message", "Plugins");
	write("one", "0.2.0", `## 0.2.0\n\n${entry}\n\n${OLDER}`);
	return execFileSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
}

test("the notes hold the newest changelog entry of each plugin whose version moved, and no other", (t) => {
	const entry = "### Minor Changes\n\n- abc1234: Something new.\n\n### Patch Changes\n\n- def5678: A fix.";
	const notes = notesFor(t, entry);
	assert.ok(notes.endsWith(`# Releases\n\n## a.one@0.2.0\n\n${entry}\n`), notes);
	assert.doesNotMatch(notes, /a\.two|The start/);
});

test("notes too long for a pull request name the versions alone", (t) => {
	const notes = notesFor(t, `- ${"long ".repeat(14_000)}`);
	assert.ok(notes.length < 65_536);
	assert.match(notes, /## a\.one@0\.2\.0/);
	assert.doesNotMatch(notes, /long long/);
});
