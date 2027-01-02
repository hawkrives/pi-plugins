// The icons Pi and our plugins draw, by their names in Google's Material Symbols, each with its drawing.
import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const MODULES = at("../../../node_modules/@earendil-works");
/** The only view box Google's have now. */
const BOX = "0 -960 960 960";

async function sources(folder: string): Promise<readonly string[]> {
	const paths = (await readdir(folder, { recursive: true })).filter(
		(path) => /(?<!\.d)\.(tsx?|js)$/.test(path) && !/(^|\/)(node_modules|test|testing|fixtures|openui)\//.test(path),
	);
	return Promise.all(paths.map((path) => readFile(join(folder, path), "utf8")));
}

export async function iconsUsed(): Promise<{
	readonly used: ReadonlyMap<string, string>;
	/** As much of a drawing as no other icon begins with. */
	readonly start: (drawing: string) => string;
}> {
	const pi = await realpath(process.env.PI_ROAM_AT ?? join(MODULES, "pi-roam"));
	const icons = join(MODULES, "elanor-icons-react/dist");
	const all = new Map<string, { readonly name: string; readonly drawing: string }>();
	for (const file of (await readdir(icons)).filter((name) => name.endsWith(".js"))) {
		const made = /createIcon\("(\w+)", "([^"]+)", "([^"]+)"\)/.exec(await readFile(join(icons, file), "utf8"));
		if (made?.[2] === BOX) all.set(made[1] as string, { name: file.slice(0, -3), drawing: made[3] as string });
	}
	const [theirs, ours] = await Promise.all([
		Promise.all([join(pi, "plugins"), join(pi, "src"), join(MODULES, "elanor-react/dist")].map(sources)),
		sources(at("../../")),
	]);
	const own = ours.join("\n");
	const text = [...theirs.flat(), own].join("\n");
	const named = new Set(
		[...text.matchAll(/\b[A-Z]\w*Icon\b|(?<=elanor-icons-react\/)[\w-]+(?=")/g)].map(([name]) => name),
	);
	// A few of ours have the drawing itself.
	const drawn = new Set([...own.matchAll(/"([Mm][^"]{12,})"/g)].map(([, drawing]) => drawing));
	const used = new Map<string, string>();
	for (const [name, icon] of all)
		if (named.has(name) || named.has(icon.name) || drawn.has(icon.drawing)) used.set(icon.name, icon.drawing);
	const drawings = [...new Set([...all.values()].map(({ drawing }) => drawing))].sort();
	const places = new Map(drawings.map((drawing, place) => [drawing, place]));
	const start = (drawing: string) => {
		const here = places.get(drawing) ?? 0;
		const shared = (other = "") => {
			let count = 0;
			while (count < drawing.length && drawing[count] === other[count]) count++;
			return count;
		};
		// Sorted, the most alike stand beside it.
		return drawing.slice(0, Math.max(16, shared(drawings[here - 1]) + 1, shared(drawings[here + 1]) + 1));
	};
	return { used, start };
}
