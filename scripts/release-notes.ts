// Prints the text of the "Version packages" pull request: the new changelog entry of each plugin whose version differs
// from the last commit's. Run it after `npm run version`, before its changes are committed.
//
//   node scripts/release-notes.ts

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** GitHub refuses a pull request's text above 65,536 characters. */
const LONGEST = 60_000;

const repository = process.argv[2] ?? fileURLToPath(new URL("../", import.meta.url));
const read = (file: string) => readFileSync(join(repository, file), "utf8");
const committed = (file: string) =>
	execFileSync("git", ["show", `HEAD:${file}`], { cwd: repository, encoding: "utf8" });

/** What a changelog says under the heading of `version`. */
function changelogEntry(changelog: string, version: string) {
	const lines = changelog.split("\n");
	const start = lines.indexOf(`## ${version}`);
	if (start === -1) throw new Error(`No changelog entry for ${version}`);
	const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
	return lines
		.slice(start + 1, end === -1 ? undefined : end)
		.join("\n")
		.trim();
}

const plugins: string[] = JSON.parse(read("package.json")).chord.plugins;
const releases = plugins.flatMap((plugin) => {
	const { name, version } = JSON.parse(read(`${plugin}/plugin.json`));
	if (version === JSON.parse(committed(`${plugin}/plugin.json`)).version) return [];
	return [{ heading: `## ${name}@${version}`, entry: changelogEntry(read(`${plugin}/CHANGELOG.md`), version) }];
});

const text = (sections: string[]) =>
	[
		"Merge this to release the versions below. Until then, each push to main brings it up to date.",
		"# Releases",
		...sections,
	].join("\n\n");

const full = text(releases.map(({ heading, entry }) => `${heading}\n\n${entry}`));
console.log(
	full.length <= LONGEST
		? full
		: text(["The changelog entries are too long to show here.", ...releases.map(({ heading }) => heading)]),
);
