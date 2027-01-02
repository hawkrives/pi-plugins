// A phone by its finger: swipes over the page, a hold on a row, and the keyboard taking room. Prints what each led to.
// Touches go through Chrome's own input, as Safari's engine takes none from a script. node test/walk/fingers.cjs
const { pw, made, signedIn, OUT, PHONE } = require("./common.cjs");
const CHAT = `/at/w/${made.chat}?app=pi.coding.app`;
(async () => {
	const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
	const page = await signedIn(browser, PHONE);
	const input = await page.context().newCDPSession(page);
	const touch = (type, at) =>
		input.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [at] });
	const open = async (path) => {
		await page.goto(made.origin + path);
		await page.waitForTimeout(2_500);
	};
	const swipe = async (from, to, y) => {
		await touch("touchStart", { x: from, y });
		for (let step = 1; step <= 12; step++) {
			await touch("touchMove", { x: from + ((to - from) * step) / 12, y });
			await page.waitForTimeout(12);
		}
		await touch("touchEnd");
		await page.waitForTimeout(900);
	};
	const now = () =>
		page.evaluate(() => {
			const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
			const inside = (e) => e.getBoundingClientRect().right > 0 && e.getBoundingClientRect().top < innerHeight;
			const sheet = [...document.querySelectorAll("[role=dialog],[role=menu]")]
				.filter((e) => seen(e) && inside(e))
				.at(-1);
			const active = document.querySelector("[data-coding-strip] [data-active]")?.textContent;
			return `${location.pathname.slice(-12)}, drawer ${document.querySelector("[data-coding-drawer]") ? "open" : "closed"}, tab ${active ?? "none"}, over it: ${sheet?.textContent.slice(0, 40) ?? "nothing"}`;
		});
	const say = async (what) => {
		console.log(what.padEnd(28), await now());
		await page.screenshot({ path: `${OUT}/finger-${what.replace(/\W+/g, "-")}.png` });
	};
	for (const [what, from, to, y] of [
		["right, over words", 120, 340, 220],
		["right, over code", 120, 340, 330],
		["right, from the edge", 10, 300, 220],
		["left, in the chat", 340, 100, 220],
	]) {
		await open(CHAT);
		await swipe(from, to, y);
		await say(what);
	}
	await open("/?app=tung.studio.home");
	const row = await page.locator(`[data-studio-card="${made.chat}"]`).boundingBox();
	await touch("touchStart", { x: row.x + 120, y: row.y + row.height / 2 });
	await page.waitForTimeout(800);
	await say("held, a row on Home");
	await touch("touchEnd");
	await page.waitForTimeout(500);
	await say("let go");
	// The keyboard: a window that lost 340px while a field has the focus. Safari keeps the window and moves the page.
	await open(CHAT);
	await page.tap("[data-composer-field] [contenteditable], [data-composer-field] textarea");
	await page.keyboard.type("Hello");
	await page.setViewportSize({ width: 412, height: 440 });
	await page.waitForTimeout(700);
	await say("keyboard up");
	await page.setViewportSize(PHONE.viewport);
	await page.waitForTimeout(700);
	await say("keyboard down");
	// On its side, and back.
	await page.setViewportSize({ width: 780, height: 412 });
	await page.waitForTimeout(900);
	await say("on its side");
	await page.setViewportSize(PHONE.viewport);
	await page.waitForTimeout(900);
	await say("upright again");
	await browser.close();
})().catch((error) => {
	console.error(String(error).slice(0, 600));
	process.exit(1);
});
