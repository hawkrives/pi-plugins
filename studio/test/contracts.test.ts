// What Studio offers other plugins (README, "For other plugins"), held to how our own ask for it: a name of Studio's in
// another package is one the README has.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";

const PACKAGES = new URL("../../", import.meta.url);
const read = (path: string) => readFile(new URL(path, PACKAGES), "utf8");

/** The other packages' sources, without their tests. */
async function others(): Promise<readonly (readonly [path: string, text: string])[]> {
	const found: (readonly [string, string])[] = [];
	for (const name of await readdir(PACKAGES)) {
		if (name === "studio") continue;
		for (const path of await readdir(new URL(`${name}/`, PACKAGES)).catch(() => []))
			if (/\.(tsx?|css)$/.test(path)) found.push([`${name}/${path}`, await read(`${name}/${path}`)]);
	}
	return found;
}

it("offers by name whatever of Studio's another plugin sets or tells", async () => {
	const [, offered = ""] = (await read("studio/README.md")).split("## For other plugins");
	const sources = await others();
	const used = sources.flatMap(([path, text]) =>
		[...text.matchAll(/data-studio-[a-z-]+|--studio-[a-z-]+/g)].map(([name]) => `${path}: ${name}`),
	);
	assert.ok(used.some((each) => each.endsWith("data-studio-ends")));
	for (const each of used) assert.ok(offered.includes(each.split(": ")[1]!), each);
});
