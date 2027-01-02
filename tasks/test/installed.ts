// This repository as a Pi installs it, with only the plugins a test needs.

import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));

/** The package in `dir` with the plugins `names` and what they share: what a test's server takes as its plugins. */
export async function installed(dir: string, names: readonly string[]): Promise<string[]> {
	const to = join(dir, "package");
	const manifest = JSON.parse(await readFile(join(REPOSITORY, "package.json"), "utf8"));
	manifest.chord.plugins = names;
	manifest.exports = Object.fromEntries(
		Object.entries(manifest.exports).filter(([key]) => names.includes(key.split("/")[1]!)),
	);
	await mkdir(to, { recursive: true });
	// MR watch tells Replies through the registries Replies declares, whether or not it is on.
	const built = names.includes("mr-watch") && !names.includes("replies") ? ["replies"] : [];
	for (const name of [...names, ...built, "shared"])
		await cp(join(REPOSITORY, name), join(to, name), { recursive: true });
	await writeFile(join(to, "package.json"), JSON.stringify(manifest));
	return [to];
}
