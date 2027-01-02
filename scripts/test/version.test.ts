import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseChangesetFile } from "@changesets/parse";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));
const read = (file: string) => readFileSync(join(REPOSITORY, file), "utf8");

const json = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`;
const manifest = (name: string, version: string) => json({ name, version, title: name });

const FILES = {
	"package.json": json({ name: "plugins", chord: { plugins: ["one", "two", "copied"] } }),
	"package-lock.json": json({ name: "plugins", lockfileVersion: 3, packages: {} }),
	".changeset/config.json": read(".changeset/config.json"),
	".changeset/first.md": '---\n"a.one": minor\n"b.copied": patch\n---\n\nSomething new.\n',
	"one/plugin.json": manifest("a.one", "0.1.0"),
	"one/CHANGELOG.md": "# Changelog\n\n## [0.1.0]\n\n- The start.\n",
	"two/plugin.json": manifest("a.two", "0.3.0"),
	"copied/plugin.json": manifest("b.copied", "0.2.0"),
	// A plugin copied from elsewhere may bring a package of its own.
	"copied/package.json": json({ name: "b-copied", version: "0.0.1", scripts: { test: "true" } }),
};

test("versioning moves what the changesets name in plugin.json and CHANGELOG.md, and nothing else", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-version-"));
	try {
		for (const [file, text] of Object.entries(FILES)) {
			mkdirSync(dirname(join(dir, file)), { recursive: true });
			writeFileSync(join(dir, file), text);
		}
		const git = (...args: string[]) =>
			execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
		git("init", "--quiet");
		git("add", ".");
		git("commit", "--quiet", "--message", "Plugins");
		const version = () =>
			execFileSync(process.execPath, [join(REPOSITORY, "scripts/version.ts"), dir], { stdio: "pipe" });
		version();
		const now = (file: string) => readFileSync(join(dir, file), "utf8");

		assert.equal(now("one/plugin.json"), manifest("a.one", "0.2.0"));
		assert.equal(now("copied/plugin.json"), manifest("b.copied", "0.2.1"));
		assert.equal(now("two/plugin.json"), FILES["two/plugin.json"]);
		assert.match(now("one/CHANGELOG.md"), /^# Changelog\n\n## 0\.2\.0\n[^[]*Something new\.\n\n## \[0\.1\.0\]/);
		assert.match(now("copied/CHANGELOG.md"), /## 0\.2\.1\n[^[]*Something new\./);
		assert.deepEqual(readdirSync(join(dir, ".changeset")), ["config.json"]);
		for (const file of ["package.json", "copied/package.json"] as const) assert.equal(now(file), FILES[file]);
		for (const file of ["one/package.json", "two/package.json"]) assert.equal(existsSync(join(dir, file)), false);

		// Main mostly has no changesets, and CI runs this on each push to it.
		const released = now("one/CHANGELOG.md");
		version();
		assert.equal(now("one/plugin.json"), manifest("a.one", "0.2.0"));
		assert.equal(now("one/CHANGELOG.md"), released);
	} finally {
		rmSync(dir, { recursive: true });
	}
});

// A mistake here would otherwise show only when main is versioned.
test("each changeset names plugins of ours, and how far each moves", () => {
	const plugins: string[] = JSON.parse(read("package.json")).chord.plugins;
	const names = plugins.map((plugin) => JSON.parse(read(`${plugin}/plugin.json`)).name);
	for (const file of readdirSync(join(REPOSITORY, ".changeset"))) {
		if (!file.endsWith(".md") || file === "README.md") continue;
		for (const { name } of parseChangesetFile(read(`.changeset/${file}`)).releases) {
			assert.ok(names.includes(name), `.changeset/${file}: no plugin is named ${name}`);
		}
	}
});

// Without a title, Changesets puts a new entry inside the newest one. A plugin copied from elsewhere may have none.
test("each changelog starts with its title", () => {
	const plugins: string[] = JSON.parse(read("package.json")).chord.plugins;
	for (const plugin of plugins) {
		assert.match(read(`${plugin}/CHANGELOG.md`), /^# Changelog\n/, `${plugin}/CHANGELOG.md`);
	}
});
