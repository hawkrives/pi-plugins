import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { changelogEntry, unreleased } from "../changelog.ts";

test("a version is unreleased until a release has its tag, and keeps its changelog entry as notes", (t) => {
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

	assert.deepEqual(unreleased(dir, ["a.one@0.1.0"]), [
		{ tag: "a.one@0.2.0", notes: "- New." },
		{ tag: "a.two@0.1.0", notes: "- By hand." },
	]);
	assert.deepEqual(unreleased(dir, ["a.one@0.1.0", "a.one@0.2.0"]), [{ tag: "a.two@0.1.0", notes: "- By hand." }]);
	assert.deepEqual(unreleased(dir, ["a.one@0.2.0", "a.two@0.1.0"]), []);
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
