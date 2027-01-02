// Holds a plugin's style sheets to the look's rules. Its `test/apart.test.ts` asks this of itself.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { it } from "node:test";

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
	it("keeps its spacing to the scale, or says why not", () => assert.deepEqual(strays(dirname(here)), []));
	it("styles only its own classes, never a bare element", () => assert.deepEqual(globals(dirname(here)), []));
	it("uses no serif face", () => assert.deepEqual(serifs(dirname(here)), []));
}
