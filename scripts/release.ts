// Makes a GitHub release, and its tag, on the checked out commit for each plugin version that has no tag yet. Needs the
// repository's tags, and `gh` signed in.
//
//   node scripts/release.ts

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { unreleased } from "./changelog.ts";

const repository = fileURLToPath(new URL("../", import.meta.url));
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repository, encoding: "utf8" }).trim();

for (const { tag, notes } of unreleased(repository)) {
	execFileSync("gh", ["release", "create", tag, "--target", commit, "--title", tag, "--notes-file", "-"], {
		cwd: repository,
		input: notes,
		stdio: ["pipe", "inherit", "inherit"],
	});
}
