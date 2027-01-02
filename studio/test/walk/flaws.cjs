// What a crawl found, by kind, each with where it was seen: node test/walk/flaws.cjs <phone|desktop> [how many of each 14]
const { fs, OUT } = require("./common.cjs");
const [device = "desktop", most = "14"] = process.argv.slice(2);
const { steps, flaws } = JSON.parse(fs.readFileSync(`${OUT}/${device}.json`, "utf8"));
for (const [kind, all] of Object.entries(flaws).sort()) {
	console.log(`\n${kind}: ${Object.keys(all).length}`);
	for (const [what, where] of Object.entries(all).slice(0, +most))
		console.log(`   ${what}   — ${where.join("; ").slice(0, 160)}`);
}
const presses = steps.filter(({ kind }) => kind === "press");
console.log(`\n${steps.length} steps, ${presses.length} controls. Not pressed, to be done by hand:`);
for (const step of presses.filter(({ later, blocked }) => later || blocked))
	console.log(`   ${step.where}: ${step.what}`);
