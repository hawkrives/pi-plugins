// An iPhone's keyboard, which Chrome and Safari on a Mac don't have: the page keeps its height, what is seen of it (the
// visual viewport) loses the keyboard's, and Safari pushes the page up. Prints what stands between each field and the
// keyboard, and keeps pictures of what would be seen over it. node test/walk/keyboard.cjs [webkit chromium]
const { pw, made, signedIn, OUT, PHONE } = require("./common.cjs");
const KEYBOARD = 380;
/** The room an iPhone's own edge takes. */
const EDGE = 34;
const FIELD = "[data-composer-field] [contenteditable], [data-composer-field] textarea";
const engines = process.argv.length > 2 ? process.argv.slice(2) : ["webkit", "chromium"];

/** Has the page see `height` less of itself, as Safari does while its keyboard is up. */
function keyboard(height) {
	Object.defineProperties(visualViewport, {
		height: { configurable: true, get: () => innerHeight - height },
		offsetTop: { configurable: true, get: () => height },
	});
	visualViewport.dispatchEvent(new Event("resize"));
}

(async () => {
	for (const engine of engines) {
		const browser = await pw[engine].launch(
			engine === "chromium" ? { executablePath: process.env.CHROMIUM_BIN } : {},
		);
		const page = await signedIn(browser, PHONE);
		page.on("pageerror", (error) => console.log("page error:", error.message));
		const look = () =>
			page.evaluate(() => {
				const seen = (e) =>
					e !== null && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
				const field = [...document.querySelectorAll('[class*="composer-module_inputGroup"]')].find(seen);
				return {
					bar: seen(document.querySelector("[data-studio-dock]")),
					share: seen(document.querySelector("[data-coding-here]")),
					underField: field === undefined ? null : Math.round(innerHeight - field.getBoundingClientRect().bottom),
				};
			});
		const shot = async (name, up) => {
			const { width, height } = page.viewportSize();
			const clip = up > 0 ? { x: 0, y: up, width, height: height - up } : undefined;
			await page.screenshot({ path: `${OUT}/keyboard-${engine}-${name}.png`, clip });
		};
		const screen = async (name, path, reach, up = KEYBOARD) => {
			await page.goto(made.origin + path);
			await page.evaluate((edge) => {
				document.documentElement.style.setProperty("--safe-area-inset-bottom", `${edge}px`);
			}, EDGE);
			await page.waitForTimeout(2_500);
			await reach();
			await page.waitForTimeout(700);
			const steps = { focused: await look() };
			await shot(`${name}-focused`, up);
			await page.evaluate(keyboard, up);
			await page.waitForTimeout(500);
			steps.up = await look();
			await shot(`${name}-up`, up);
			// Its own button closes it, and the field keeps the focus.
			await page.evaluate(keyboard, 0);
			await page.waitForTimeout(500);
			steps.closed = await look();
			await shot(`${name}-closed`, 0);
			console.log(engine, name, JSON.stringify(steps));
		};
		const chat = `/at/w/${made.chat}?app=pi.coding.app`;
		await screen("chat", chat, async () => {
			await page.tap(FIELD);
			await page.keyboard.type("Does it still flicker?");
		});
		await screen("replies", `/at/w/${made.link}?app=pi.coding.app`, () => page.tap(FIELD));
		await screen("home", "/", () => page.tap(FIELD));
		await screen("search", chat, async () => {
			await page.tap("[data-coding-rail-open]");
			await page.waitForTimeout(700);
			await page.getByRole("button", { name: "Search" }).first().tap();
		});
		await page.setViewportSize({ width: 780, height: 372 });
		await screen("sideways", chat, () => page.tap(FIELD), 230);
		await browser.close();
	}
})().catch((error) => {
	console.error(String(error).slice(0, 600));
	process.exit(1);
});
