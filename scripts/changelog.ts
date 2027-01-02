// What the release scripts read from the plugins and their changelogs.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What a changelog says under the heading of `version`: `## 1.2.3` from Changesets, `## [1.2.3]` by hand. */
export function changelogEntry(changelog: string, version: string) {
	const lines = changelog.split("\n");
	const start = lines.findIndex((line) => line === `## ${version}` || line === `## [${version}]`);
	if (start === -1) throw new Error(`No changelog entry for ${version}`);
	const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
	return lines
		.slice(start + 1, end === -1 ? undefined : end)
		.join("\n")
		.trim();
}

/** Each plugin's folder and version, the tag of that version, and its changelog entry. */
export function pluginVersions(repository: string) {
	const read = (file: string) => readFileSync(join(repository, file), "utf8");
	const plugins: string[] = JSON.parse(read("package.json")).chord.plugins;
	return plugins.map((plugin) => {
		const { name, version }: { name: string; version: string } = JSON.parse(read(`${plugin}/plugin.json`));
		return {
			plugin,
			version,
			tag: `${name}@${version}`,
			notes: changelogEntry(read(`${plugin}/CHANGELOG.md`), version),
		};
	});
}

/** The versions no git tag names yet. */
export function unreleased(repository: string) {
	const tags = new Set(execFileSync("git", ["tag", "--list"], { cwd: repository, encoding: "utf8" }).split("\n"));
	return pluginVersions(repository)
		.filter(({ tag }) => !tags.has(tag))
		.map(({ tag, notes }) => ({ tag, notes }));
}
