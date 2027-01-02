// Holds every plugin of this repository to its own concern (`AGENTS.md`, "One concern each"): it may use of another only what
// that one offers under "For other plugins" in its README, by a copy that says where it is from. Each package's
// `test/apart.test.ts` asks this of itself, so its own tests fail when it reaches further.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { it } from "node:test";

const PACKAGES = resolve(import.meta.dirname, "..");
const PI = resolve(import.meta.dirname, "../node_modules/@earendil-works");
/** Not ours to judge: what is installed or built, tests, and the drawing library Visuals brings along. */
const SKIPPED = new Set(["node_modules", "test", "dist", "library.js", "library.css"]);

function filesIn(folder: string, ends: RegExp, skipped = SKIPPED): string[] {
	if (!existsSync(folder)) return [];
	return readdirSync(folder, { withFileTypes: true }).flatMap((each) => {
		if (each.name.startsWith(".") || skipped.has(each.name)) return [];
		const path = join(folder, each.name);
		if (each.isDirectory()) return filesIn(path, ends, skipped);
		return ends.test(each.name) ? [path] : [];
	});
}

const text = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
/** The code alone, as a comment may name whom it likes. */
const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;{}(,])\/\/[^\n]*/g, "$1");
/** What its comments say, without where their lines break. */
const wordsOf = (source: string) => source.replace(/\n\s*(?:\/\/|\*)? ?/g, " ");

/** What each plugin offers the others, as its README says. */
const offered = () =>
	readdirSync(PACKAGES)
		.map(
			(name) =>
				/^## For other plugins\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(text(join(PACKAGES, name, "README.md")))?.[1],
		)
		.join("\n");

/** Pi's and Elanor's own sources, for the names that are theirs. */
let theirs: string | undefined;
const pis = () => {
	theirs ??= [...readdirSync(PI).filter((name) => /^(elanor|design)/.test(name)), "pi-roam/plugins", "pi-roam/src"]
		.flatMap((folder) => filesIn(join(PI, folder), /\.(tsx?|css|m?js)$/, new Set(["test", "translations"])))
		.map(text)
		.join("\n");
	return theirs;
};

/** The names in `code` of what `pattern` finds, each once. */
const names = (code: string, pattern: RegExp) => new Set([...code.matchAll(pattern)].map(([, name]) => name as string));
const attribute = (key: string) => `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** Where the package in `folder` reaches past what the others offer, a line for each. */
export function reaches(folder: string): string[] {
	const own = basename(folder);
	const others = readdirSync(PACKAGES).filter(
		(name) => name !== own && existsSync(join(PACKAGES, name, "plugin.json")),
	);
	const found: string[] = [];
	const paths = filesIn(folder, /\.(tsx?|css|m?js)$/);
	const files = paths.map((path) => ({ at: relative(folder, path), source: text(path), code: codeOf(text(path)) }));
	const all = files.map(({ code }) => code).join("\n");
	const offers = offered();

	for (const { at, source, code } of files) {
		for (const [, from] of code.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g))
			if (relative(folder, resolve(folder, dirname(at), from as string)).startsWith(".."))
				found.push(`${at} imports ${from}, which is not in this package`);
		// A copy of another's contract says whose it is, and names nobody else.
		const copied = /\bcopy of\b.{0,200}?packages\/([\w-]+)\/([\w./-]+\w)/i.exec(wordsOf(source));
		if (copied !== null && !existsSync(join(PACKAGES, copied[1] as string, copied[2] as string)))
			found.push(`${at} says it is a copy from packages/${copied[1]}/${copied[2]}, which isn't there`);
		for (const other of others)
			if (
				new RegExp(`\\btung(?:\\.|__|:)${other.replace("-", "[-_]")}\\b`).test(code) &&
				copied?.[1] !== other &&
				!wordsOf(source).includes(`carried over from tung.${other}`)
			)
				found.push(`${at} names tung.${other}, and is no copy of a contract of its`);
		// (What it kept itself while it was still part of another is carried over from that one's name.)
		// The same helper in several packages: one file, byte for byte.
		const twins = /\bthe same file in ([^.:]+)/i.exec(wordsOf(source))?.[1] ?? "";
		for (const [, twin] of twins.matchAll(/packages\/([\w-]+)/g))
			if (text(join(PACKAGES, twin as string, at)) !== source)
				found.push(`${at} differs from the one in packages/${twin}`);
		for (const fragment of names(code, /\[class[*^$]?=["'](?:[^"']*_)?_?([a-z][a-z_]*)_\w+["']/g))
			for (const other of others)
				if (
					existsSync(join(PACKAGES, other, `${fragment}.module.css`)) &&
					!pis().includes(`${fragment}.module.css`)
				)
					found.push(`${at} leans on a class of ${other}'s ${fragment}.module.css`);
	}

	// An attribute it looks for has to be set by itself, by Pi, or by a plugin that offers it.
	const sets = new Set([
		...names(all, /(?<!\[)\b(data-[a-z][\w-]*)/g),
		...[...names(all, /dataset\.(\w+)/g)].map(attribute),
		...names(
			filesIn(folder, /^library\.(js|css)$/, new Set(["node_modules"]))
				.map(text)
				.join("\n"),
			/\b(data-[a-z][\w-]*)/g,
		),
	]);
	for (const looked of names(all, /\[(data-[a-z][\w-]*)/g)) {
		if (sets.has(looked) || offers.includes(looked) || pis().includes(looked)) continue;
		if (pis().includes(`dataset.${looked.slice(5).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())}`))
			continue;
		found.push(`it looks for ${looked}, which neither it nor Pi sets and no plugin offers`);
	}
	// So does a measure or colour it sets for others or takes from them.
	const mine = names(all, /(--(?!semantic-|primitive-)[a-z][\w-]*)\s*:/g);
	for (const other of others) {
		const css = filesIn(join(PACKAGES, other), /\.css$/)
			.map((path) => codeOf(text(path)))
			.join("\n");
		const sheets = files
			.filter(({ at }) => at.endsWith(".css"))
			.map(({ code }) => code)
			.join("\n");
		const [here, there] = [names(sheets, /var\((--[\w-]+)/g), names(css, /var\((--[\w-]+)/g)];
		const theirsToo = names(css, /(--[a-z][\w-]*)\s*:/g);
		for (const taken of here)
			if (
				!/^--(semantic|primitive)-/.test(taken) &&
				!mine.has(taken) &&
				theirsToo.has(taken) &&
				!offers.includes(taken) &&
				!pis().includes(taken)
			)
				found.push(`it takes ${taken} from ${other}, which doesn't offer it`);
		for (const given of mine)
			if (
				!here.has(given) &&
				!all.includes(`"${given}"`) &&
				there.has(given) &&
				!offers.includes(given) &&
				!pis().includes(given)
			)
				found.push(`it sets ${given}, which is ${other}'s and not offered`);
	}
	return [...new Set(found)];
}

/** The spacing of `docs/look.md`, and a hairline. */
const SPACES = new Set([0, 1, 2, 4, 6, 8, 12, 16, 24, 32]);

/** The paddings, margins and gaps in `folder` that are off that scale, without a comment beside or right over them. */
export function strays(folder: string): string[] {
	return filesIn(folder, /\.css$/).flatMap((path) => {
		const lines = text(path).split("\n");
		return lines.flatMap((line, at) => {
			const says = /^\s*(?:(?:padding|margin)[\w-]*|(?:row-|column-)?gap):([^;]*)/.exec(line)?.[1];
			if (says === undefined || line.includes("/*") || lines[at - 1]?.trimEnd().endsWith("*/")) return [];
			// What a measure falls back to is its owner's.
			const sizes = says.replace(/(var\([\w-]+),[^()]*\)/g, "$1)").matchAll(/(?<![\w.])(\d*\.?\d+)(px|rem)\b/g);
			return [...sizes].some(([, size, unit]) => !SPACES.has(Number(size) * (unit === "rem" ? 16 : 1)))
				? [`${relative(folder, path)}:${at + 1} ${line.trim()}`]
				: [];
		});
	});
}

/**
 * The rules in `folder`'s CSS that reach beyond the plugin: a selector without a class or attribute of its own, such as a
 * bare `button`. A plugin's styles load into every page of Pi, so such a rule restyles Pi's parts and other plugins'
 * (Tung, 1 Jan 2027: Coffee's `button { color: inherit }` darkened every solid button's label). One that must, as Studio's
 * tokens on `:root`, has a comment right above it saying why.
 */
export function globals(folder: string): string[] {
	return filesIn(folder, /\.css$/).flatMap((path) => {
		// A comment right above a rule says why it reaches further; only what is inside comments is taken out.
		const css = text(path).replace(/\/\*[\s\S]*?\*\//g, (comment) => `/*${"x".repeat(comment.length - 4)}*/`);
		return [...css.matchAll(/(^|[{};]|\*\/)\s*([^{}@;/]+?)\s*\{/g)].flatMap(([, before, selector]) =>
			(before === "*/" ? [] : topLevel(selector as string))
				.filter(
					(part) => part !== "" && !part.startsWith("&") && !/^(from|to|\d+%)$/.test(part) && !/[.[#]/.test(part),
				)
				.map((part) => `${relative(folder, path)}: ${part}`),
		);
	});
}

/** A selector list's parts, split at commas outside parentheses. */
function topLevel(selector: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let part = "";
	for (const letter of selector) {
		if (letter === "(") depth++;
		if (letter === ")") depth--;
		if (letter === "," && depth === 0) {
			parts.push(part.trim());
			part = "";
		} else part += letter;
	}
	return [...parts, part.trim()];
}

/**
 * Serif faces in `folder`'s CSS (Tung, 1 Jan 2027: "don't use serif"), and `ui-monospace` with nothing after it: Chromium
 * lacks it and falls back to a serif.
 */
export function serifs(folder: string): string[] {
	return filesIn(folder, /\.css$/).flatMap((path) =>
		text(path)
			.split("\n")
			.flatMap((line, at) =>
				/font(-family)?\s*:/.test(line) &&
				(/(?<!sans-)\bserif\b|georgia|times new roman|ui-serif/i.test(line) || /ui-monospace\s*(;|$)/.test(line))
					? [`${relative(folder, path)}:${at + 1} ${line.trim()}`]
					: [],
			),
	);
}

/** Declares the tests, for the package whose `test` folder is `here`. */
export function staysApart(here: string): void {
	it("uses of our other plugins only what they offer", () => assert.deepEqual(reaches(dirname(here)), []));
	it("keeps its spacing to the scale, or says why not", () => assert.deepEqual(strays(dirname(here)), []));
	it("styles only its own classes, never a bare element", () => assert.deepEqual(globals(dirname(here)), []));
	it("uses no serif face", () => assert.deepEqual(serifs(dirname(here)), []));
}
