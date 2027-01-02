// Makes a GitHub release, and its tag, on the checked out commit for each plugin version that has no release yet. Needs
// `gh` signed in.
//
//   node scripts/release.ts

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { unreleased } from "./changelog.ts";

const repository = fileURLToPath(new URL("../", import.meta.url));
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repository, encoding: "utf8" }).trim();
// Releases, not tags: when GitHub fails halfway, it can leave a tag without its release. `gh` then uses that tag.
const released = execFileSync(
	"gh",
	["api", "--paginate", "repos/{owner}/{repo}/releases?per_page=100", "--jq", ".[].tag_name"],
	{ cwd: repository, encoding: "utf8" },
).split("\n");

for (const { tag, notes } of unreleased(repository, released)) {
	execFileSync("gh", ["release", "create", tag, "--target", commit, "--title", tag, "--notes-file", "-"], {
		cwd: repository,
		input: notes,
		stdio: ["pipe", "inherit", "inherit"],
	});
}
