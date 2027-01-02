// What the walks share: the rig's content (up.sh leaves it in WALK), and a browser of Safari's engine or Chrome's.
const fs = require("node:fs");
const WALK = process.env.WALK ?? "/tmp/pi-walk";
const OUT = process.env.WALK_OUT ?? `${WALK}/seen`;
fs.mkdirSync(OUT, { recursive: true });
const read = (name) => fs.readFileSync(`${WALK}/${name}`, "utf8").trim();
const made = JSON.parse(read("made.json"));
/** What a page keeps for itself (folds, sizes): put back before each screen, so that one walk can't change another's. */
const storage = JSON.parse(read("storage.json"));
const pw = require(`${process.env.PLAYWRIGHT ?? "/tmp/pt"}/node_modules/playwright-core`);
const launch = () =>
	process.env.ENGINE === "chromium"
		? pw.chromium.launch({ executablePath: process.env.CHROMIUM_BIN })
		: pw.webkit.launch();
/** A page signed in as the owner of the rig's Pi. */
const signedIn = async (browser, options) => {
	const page = await (await browser.newContext(options)).newPage();
	await page.goto(`${made.origin}/_pi-roam/signed-in`);
	await page.evaluate((all) => {
		for (const [key, value] of all) localStorage.setItem(key, value);
	}, storage);
	return page;
};
const PHONE = { viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1304, height: 833 }, deviceScaleFactor: 2 };
module.exports = { fs, pw, made, storage, topic: read("topic.txt"), launch, signedIn, OUT, PHONE, DESKTOP };
