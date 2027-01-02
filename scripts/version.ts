// Moves each plugin to the version its changesets in `.changeset/` ask for, writes the changelogs and deletes the
// changesets. Changesets versions npm workspace packages only, so each plugin folder is one while it runs: its
// `plugin.json` alone holds its version.
//
//   npm run version

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repository = process.argv[2] ?? fileURLToPath(new URL("../", import.meta.url));
const changesets = createRequire(import.meta.url).resolve("@changesets/cli/bin.js");

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));

const root = join(repository, "package.json");
const plugins: string[] = json(root).chord.plugins;
const packageFiles = plugins.map((plugin) => join(repository, plugin, "package.json"));
/** Every file this writes only for Changesets, as it was before. */
const before = [root, ...packageFiles].map((file) => [file, read(file)] as const);

try {
	writeFileSync(root, JSON.stringify({ ...json(root), workspaces: plugins }));
	for (const plugin of plugins) {
		const { name, version } = json(join(repository, plugin, "plugin.json"));
		writeFileSync(join(repository, plugin, "package.json"), JSON.stringify({ name, version, private: true }));
	}
	execFileSync(process.execPath, [changesets, "version", "--allow-no-changes"], { cwd: repository, stdio: "inherit" });
	for (const plugin of plugins) {
		const { version } = json(join(repository, plugin, "package.json"));
		const manifest = join(repository, plugin, "plugin.json");
		// Only the version's own text, so that the file keeps its layout.
		writeFileSync(manifest, readFileSync(manifest, "utf8").replace(/("version":\s*)"[^"]*"/, `$1"${version}"`));
	}
} finally {
	for (const [file, text] of before) {
		if (text === undefined) rmSync(file, { force: true });
		else writeFileSync(file, text);
	}
}
