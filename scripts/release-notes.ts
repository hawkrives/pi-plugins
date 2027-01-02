// Prints the text of the "Version packages" pull request: the new changelog entry of each plugin whose version differs
// from the last commit's. Run it after `npm run version`, before its changes are committed.
//
//   node scripts/release-notes.ts

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pluginVersions } from "./changelog.ts";

/** GitHub refuses a pull request's text above 65,536 characters. */
const LONGEST = 60_000;

const repository = process.argv[2] ?? fileURLToPath(new URL("../", import.meta.url));
const committedVersion = (plugin: string) =>
	JSON.parse(execFileSync("git", ["show", `HEAD:${plugin}/plugin.json`], { cwd: repository, encoding: "utf8" }))
		.version;

const releases = pluginVersions(repository).filter(({ plugin, version }) => version !== committedVersion(plugin));

const text = (sections: string[]) =>
	[
		"Merge this to release the versions below. Until then, each push to main brings it up to date.",
		"# Releases",
		...sections,
	].join("\n\n");

const full = text(releases.map(({ tag, notes }) => `## ${tag}\n\n${notes}`));
console.log(
	full.length <= LONGEST
		? full
		: text(["The changelog entries are too long to show here.", ...releases.map(({ tag }) => `## ${tag}`)]),
);
