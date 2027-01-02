// Every name of Pi's that the look leans on, found in Pi: the pieces of class names in the style sheets
// (`[class*="_rail_line"]`) and the data attributes, in the sheets and the code. A name is no promised API, so an update
// that renames one fails here, by that name. Reads files alone. PI_ROAM_AT=<folder of @earendil-works/pi-roam> looks in
// another Pi than the one installed here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const OURS = fileURLToPath(new URL("../", import.meta.url));
const PI = await realpath(
	process.env.PI_ROAM_AT ?? fileURLToPath(new URL("../../../node_modules/@earendil-works/pi-roam", import.meta.url)),
);

/** Studio's own: told to other plugins (README), or set and read in one part of it, as `done.tsx` does. */
const MINE = /^data-(studio-|tung-done|(quiet-(line|turn|keeps|steps|earlier)|on|mood|in-use|still)$)/;

/** The files under `folder` that end so, with what is in them. */
async function filesOf(folder: string, ends: RegExp): Promise<readonly (readonly [path: string, text: string])[]> {
	const paths = (await readdir(folder, { recursive: true })).filter(
		(path) => ends.test(path) && !/(^|\/)(node_modules|test|testing)\//.test(path),
	);
	return Promise.all(paths.map(async (path) => [path, await readFile(join(folder, path), "utf8")] as const));
}

const [ours, pis, srcs, elanors] = await Promise.all([
	readdir(OURS).then((names) =>
		Promise.all(
			names
				.filter((name) => /\.(tsx?|css)$/.test(name))
				.map(async (name) => [name, await readFile(join(OURS, name), "utf8")] as const),
		),
	),
	filesOf(join(PI, "plugins"), /\.(tsx?|css)$/),
	filesOf(join(PI, "src"), /\.(tsx?|css)$/),
	// Elanor, and what it is made with.
	Promise.all([
		filesOf(join(PI, "../elanor-react/dist"), /\.(js|css)$/),
		filesOf(join(PI, "../../@base-ui/react"), /\.js$/),
	]).then((all) => all.flat()),
]);

/** Each name found by `pattern` in Studio's files, with the files it is in. */
function named(pattern: RegExp): ReadonlyMap<string, string> {
	const found = new Map<string, Set<string>>();
	// Not what is only spoken of.
	for (const [path, text] of ours)
		for (const [, name = ""] of text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").matchAll(pattern))
			found.set(name, (found.get(name) ?? new Set()).add(path));
	return new Map([...found].map(([name, paths]) => [name, [...paths].join(", ")]));
}

function assertFound(names: ReadonlyMap<string, string>, has: (name: string) => boolean): void {
	assert.ok(names.size > 20, `${names.size} names read`);
	assert.deepEqual(
		[...names].filter(([name]) => !has(name)).map(([name, where]) => `${name} (${where})`),
		[],
		"names that this Pi has no more",
	);
}

it("finds each class it names in Pi's style sheets", () => {
	// A class of Pi's is called by its sheet and its own name: `line` of `rail.module.css` is `…_rail_line`.
	const pi = [...pis, ...srcs].flatMap(([path, text]) => {
		if (!path.endsWith(".module.css")) return [];
		const sheet = basename(path, ".module.css").replaceAll("-", "_");
		return [...text.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name]) => `_${sheet}_${name}`);
	});
	const elanor = elanors.map(([, text]) => text).join("\n");
	assertFound(named(/\[class\*=\\?["']([^"'\\]+)/g), (name) =>
		name.startsWith("_") ? pi.some((each) => each.includes(name)) : elanor.includes(name),
	);
});

it("finds each data attribute it names in Pi", () => {
	const all = [...pis, ...srcs, ...elanors].map(([, text]) => text).join("\n");
	const camel = (name: string) => name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
	const names = new Map([...named(/(data-[a-z][a-z-]*[a-z])/g)].filter(([name]) => !MINE.test(name)));
	assertFound(
		names,
		(name) => new RegExp(`${name}(?![a-z-])`).test(all) || new RegExp(`dataset\\.${camel(name)}\\b`).test(all),
	);
});

it("draws the page as this Pi does", async () => {
	// `page-kept.tsx` follows these two by hand: where they changed, bring it up to them, and then this.
	const files = ["page-view.tsx", "hosted-view.tsx"].map((name) => readFile(join(PI, "plugins/things", name), "utf8"));
	const text = (await Promise.all(files)).join("");
	assert.equal(createHash("sha256").update(text).digest("hex").slice(0, 16), "721453e17fa8f841");
});
