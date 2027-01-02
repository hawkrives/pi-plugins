// Makes `thin-drawings.ts`: every icon Pi and our plugins use, thin and with round ends, as the bar's at a phone's foot. Pi's icons are
// Google's Material Symbols by their names, so the same one in weight 300 stands in for each, by its drawing alone, wherever it
// is: `node thin.mjs <folder of @material-symbols/svg-300>`. Run it again when `test/thin.test.ts` names an icon that has none.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { iconsUsed } from "./test/icons-used.ts";

const thin = process.argv[2];
if (thin === undefined) throw new Error("node thin.mjs <folder of @material-symbols/svg-300>");
/** Names of Pi's that Google has otherwise by now. */
const NOW = { done: "check", "expand-less": "keyboard-arrow-up", "expand-more": "keyboard-arrow-down" };
/**
 * Ours, in lines: the Inbox, as the bar had it first, and what stands over the bar in white, which looks heavier than grey: fewer
 * strokes than Google's there, and finer ones.
 */
const LINES = {
	menu: "M4 8.5h16M4 15.5h10",
	inbox: "M3.5 13.5 6.2 6a2 2 0 0 1 1.9-1.3h7.8A2 2 0 0 1 17.8 6l2.7 7.5v3.8a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2zM3.5 13.5h4.7c.4 1.7 1.9 2.7 3.8 2.7s3.4-1 3.8-2.7h4.7",
	keyboard:
		"M6 6.5h12a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 15V9A2.5 2.5 0 0 1 6 6.5zM7.5 10.2h.01M10.5 10.2h.01M13.5 10.2h.01M16.5 10.2h.01M9 13.9h6",
	mic: "M12 4a2.6 2.6 0 0 1 2.6 2.6v4.8a2.6 2.6 0 0 1-5.2 0V6.6A2.6 2.6 0 0 1 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3",
	stop: "M8.5 7h7A1.5 1.5 0 0 1 17 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5v-7A1.5 1.5 0 0 1 8.5 7z",
};

const FINER = new Set(["keyboard", "mic", "stop"]);

/** As exact as a screen shows it; apart from the number before it, as a drawing may leave out what is between two. */
const short = (path) =>
	path
		.replace(/-?\d*\.\d+/g, (number) => ` ${Math.round(Number(number) * 10) / 10}`)
		.replace(/([A-Za-z]) /g, "$1")
		.replace(/ -/g, "-");

/** Google's thin one by its name. */
const drawn = async (name) => {
	const file = join(thin, "rounded", `${name.replaceAll("-", "_")}.svg`);
	return /<path d="([^"]+)"/.exec(await readFile(file, "utf8").catch(() => ""))?.[1];
};

const { used, start } = await iconsUsed();
/** [how Pi's drawing begins, the thin one]; in lines [.., .., their width]. */
const all = [];
for (const [name, drawing] of used) {
	const lines = LINES[name];
	if (lines !== undefined) all.push([start(drawing), lines, FINER.has(name) ? 1.15 : 1.35]);
	else {
		const path = await drawn(NOW[name] ?? name);
		if (path === undefined) console.log(`none: ${name}`);
		else all.push([start(drawing), short(path)]);
	}
}
/** Drawn by Pi itself, for its commands on what the sidebar shows. */
const PIS = { "M480 -216L144 -480": "layers-clear", "M480 -394L180 -630": "layers" };
for (const [begins, name] of Object.entries(PIS)) all.push([begins, short(await drawn(name))]);
await writeFile(
	new URL("thin-drawings.ts", import.meta.url),
	`// Made by \`thin.mjs\`: Google's Material Symbols, Apache-2.0, weight 300, and a few of ours in lines.\nexport const DRAWINGS: readonly (readonly [begins: string, thin: string, lines?: number])[] = ${JSON.stringify(all)};\n`,
);
console.log(`${all.length} of ${used.size}`);
