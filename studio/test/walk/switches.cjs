// How long going from one screen to another takes on a phone, from the finger's press: `sign`, the first thing seen to change;
// `there`, the new screen's own words or rows; `still`, nothing on it moves any more. A table, not a test: a busy Mac makes all of it slower,
// so it says how busy it was.
//   node test/walk/switches.cjs /tmp/pi-much.json [rounds 10] ["Home|chat": only these]
// ENGINE=webkit for Safari's (which nothing slows), SLOW=1 for none (4), FAR=60 for a Pi that far away (ms there and back),
// STILL=1 for a person who wants no movement, OUT=<file> for every number, SHOTS=<folder>.
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const made = JSON.parse(fs.readFileSync(process.argv[2] ?? "/tmp/pi-much.json", "utf8"));
const [rounds, only] = [Number(process.argv[3] ?? 10), process.argv[4]?.split("|")];
const pw = require(`${process.env.PLAYWRIGHT ?? "/tmp/pt"}/node_modules/playwright-core`);
const webkit = process.env.ENGINE === "webkit";
const slow = webkit ? 1 : Number(process.env.SLOW ?? 4);
/** How long a finger is down (ms), which is in all times. */
const FINGER = 70;
const has = (name) => made.ours.includes(name);

/** The Pi as from a phone on its way: whatever is sent comes later by half of `far`, each way. */
const farAway = (far) =>
	new Promise((done) => {
		const { hostname, port } = new URL(made.origin);
		// Pi answers to its own name alone.
		const named = (part) =>
			/^(GET|HEAD|POST) /.test(part.toString("latin1", 0, 5))
				? Buffer.from(
						part.toString("latin1").replaceAll(`127.0.0.1:${server.address().port}`, `${hostname}:${port}`),
						"latin1",
					)
				: part;
		const late = (from, to) => {
			from.on("data", (part) => setTimeout(() => to.writable && to.write(named(part)), far / 2));
			from.on("close", () => setTimeout(() => to.destroy(), far / 2));
			from.on("error", () => to.destroy());
		};
		const server = net.createServer((phone) => {
			const pi = net.connect(Number(port), hostname);
			phone.setNoDelay();
			pi.setNoDelay();
			late(phone, pi);
			late(pi, phone);
		});
		server.unref();
		server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${server.address().port}`));
	});

// In the page: what is seen at points spread over it, at every frame, from the press on.
const WATCH = () => {
	const spread = [];
	const read = () => {
		if (spread.length === 0)
			for (let y = 20; y < innerHeight; y += 44) for (const x of [28, 120, 230, 360]) spread.push([x, y]);
		const seen = [];
		for (const [x, y] of spread) {
			let at = document.elementFromPoint(x, y);
			// A creature walks for ever.
			at = at?.closest("[class*=creature]")?.parentElement ?? at;
			if (at === null) continue;
			const box = at.getBoundingClientRect();
			seen.push([at.localName, box.left, box.top, box.width, box.height]);
		}
		for (const each of document.querySelectorAll(
			"nav :is([aria-current], [data-lit]), [data-studio-title], [data-coding-chip][data-active]",
		))
			seen.push([each.textContent, each.getAttribute("aria-label")]);
		return seen;
	};
	// A hair's breadth is nothing a person sees move.
	const same = (a, b) =>
		a.length === b.length &&
		a.every((one, at) =>
			one.every((part, nth) =>
				nth === 0 || typeof part !== "number" ? part === b[at][nth] : Math.abs(part - b[at][nth]) < 1.5,
			),
		);
	// Not what is kept on the page out at its side.
	const isThere = (selector) =>
		[...document.querySelectorAll(selector)].some(
			(each) => each.checkVisibility() && each.getBoundingClientRect().right > 0,
		);
	const moves = () =>
		document.getAnimations().some((each) => {
			const { endTime, iterations } = each.effect?.getComputedTiming() ?? {};
			return (
				each.playState === "running" &&
				iterations !== Infinity &&
				endTime < 5000 &&
				each.effect.target?.checkVisibility() === true
			);
		});
	window.__watch = (there) => {
		const all = { sign: undefined, there: undefined, still: 0, busy: 0, longest: 0, by: [] };
		const before = read();
		let last = before;
		let began;
		const longs = new PerformanceObserver((list) => {
			for (const { duration, startTime } of list.getEntries())
				if (began !== undefined && startTime + duration > began) {
					all.busy += duration;
					all.longest = Math.max(all.longest, duration);
				}
		});
		try {
			longs.observe({ entryTypes: ["longtask"] });
		} catch {}
		const press = () => {
			began ??= performance.now();
		};
		addEventListener("pointerdown", press, { capture: true, once: true });
		addEventListener("touchstart", press, { capture: true, once: true });
		window.__seen = new Promise((done) => {
			const frame = () => {
				const at = performance.now();
				if (began !== undefined) {
					const now = read();
					// The next frame shows what this one found.
					if (!same(now, before)) all.sign ??= at - began;
					if (all.there === undefined && isThere(there)) all.there = at - began;
					const moving = moves();
					if (!same(now, last) || moving) {
						all.still = at - began;
						last = now;
					}
					if (
						(all.there !== undefined && at - began - Math.max(all.still, all.there) > 400) ||
						at - began > 8000
					) {
						longs.disconnect();
						all.still = Math.max(all.still, all.there ?? 8000);
						done(all);
						return;
					}
				}
				requestAnimationFrame(frame);
			};
			requestAnimationFrame(frame);
		});
	};
};

const HOME = has("studio") ? "tung.studio.home" : "pi.home.app";
const app = (id) => `[data-studio-app="${id}"]`;
const HOME_THERE = has("studio") ? "[data-studio-home] [data-studio-card]" : '[data-frame="app"] main a';
const chat = (id) =>
	`[data-transcript-session="${id}"] [data-scroll-anchor] [data-transcript-answer], [data-coding-session="${id}"] [data-scroll-anchor] [data-transcript-answer]`;
const row = (id) => `[data-coding-drawer] [data-coding-row="${id}"], [data-coding-rail] [data-coding-row="${id}"]`;
const CODING = app("pi.coding.app");
const TITLE = "button[data-studio-title]";
const chip = (nth) => `[data-coding-chip]:nth-child(${nth}) [role=tab]`;
/** [what, press, there, how it is got ready]: in this order, twice: the first time, and coming back. */
const STEPS = [
	["Home → chat", `[data-studio-card="${made.short}"]`, chat(made.short), has("studio") ? "more" : undefined],
	["chat → Home", app(HOME), HOME_THERE],
	["Home → long chat", `[data-studio-card="${made.long}"]`, chat(made.long)],
	["long chat → Coordinator", app("tung.coordinator.app"), "[data-coordinator-place], [data-coordinator-tab]"],
	["Coordinator → Coding (long chat)", CODING, chat(made.long)],
	["long chat → Tutor", app("tung.tutor.app"), '[data-tutor-topics] a, a[href*="tung.tutor"][href*="/t/"]'],
	["Tutor → Inbox", '[data-studio-global="inbox"]', '[data-studio-global="inbox"][aria-current]'],
	["Inbox → Coding (long chat)", CODING, chat(made.long)],
	["list of sessions", "[data-coding-rail-open]", row(made.short)],
	["list → chat", row(made.short), chat(made.short)],
	["list → other chat", row(made.other), chat(made.other), "[data-coding-rail-open]"],
	["list → long chat", row(made.long), chat(made.long), "[data-coding-rail-open]"],
	["sheet behind the name", TITLE, "[role=dialog] [data-studio-act]"],
	["long chat → Home", app(HOME), HOME_THERE, "Escape"],
	["Home → Coding (long chat)", CODING, chat(made.long)],
	["keyboard sign", "[data-studio-write]", '[data-studio-chat="open"]'],
	["Files tab", chip(2), "[data-coding-chip]:nth-child(2)[data-active]", "tabs"],
	["Changes tab", chip(3), "[data-coding-chip]:nth-child(3)[data-active]"],
	["Chat tab", chip(1), chat(made.long)],
	["Coding → Coordinator", app("tung.coordinator.app"), "[data-coordinator-place], [data-coordinator-tab]"],
	[
		"Coordinator: one opened",
		`[data-coordinator-place="${made.coordinators?.[0]}"] a, a[data-coordinator-place="${made.coordinators?.[0]}"]`,
		"[data-coordinator-tab]",
		"list",
	],
	[
		"Coordinator: Threads",
		'[data-coordinator-tab="threads"]',
		'[data-coordinator-tab="threads"]:is([aria-selected=true], [aria-current], [data-active])',
	],
	[
		"Coordinator: Context",
		'[data-coordinator-tab="context"]',
		'[data-coordinator-tab="context"]:is([aria-selected=true], [aria-current], [data-active])',
	],
	[
		"Coordinator: Chat",
		'[data-coordinator-tab="chat"]',
		'[data-coordinator-tab="chat"]:is([aria-selected=true], [aria-current], [data-active])',
	],
	["Coordinator → Home", app(HOME), HOME_THERE],
];

(async () => {
	const browser = webkit
		? await pw.webkit.launch()
		: await pw.chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
	const context = await browser.newContext({
		viewport: { width: 402, height: 780 },
		deviceScaleFactor: webkit ? 3 : 2,
		isMobile: true,
		hasTouch: true,
		bypassCSP: process.env.FAR !== undefined,
		reducedMotion: process.env.STILL ? "reduce" : "no-preference",
	});
	await context.addInitScript(WATCH);
	const far = Number(process.env.FAR ?? 0);
	if (far > 0) made.origin = await farAway(far);
	const all = {};
	const load = os.loadavg()[0];
	const errors = [];
	for (let round = 0; round < rounds; round++) {
		const page = await context.newPage();
		page.on("pageerror", (error) => errors.push(String(error)));
		await page.goto(`${made.origin}/_pi-roam/signed-in`);
		await page.evaluate(() => sessionStorage.clear());
		await page.evaluate((storage) => {
			localStorage.clear();
			for (const [key, value] of storage) localStorage.setItem(key, value);
		}, made.storage);
		const input = webkit ? undefined : await context.newCDPSession(page);
		if (slow > 1) await input.send("Emulation.setCPUThrottlingRate", { rate: slow });
		await page.goto(`${made.origin}/?app=${HOME}`);
		await page.waitForSelector(HOME_THERE, { timeout: 60_000 });
		await page.waitForTimeout(2_000);
		// Without Studio the way round is the same links, as Pi has them two presses away.
		const bar = () =>
			page.evaluate(() => {
				const nav = document.createElement("nav");
				nav.style.cssText = "position:fixed;inset:auto 0 0 0;z-index:9;display:flex;height:46px;background:#eee";
				const apps = ["pi.home.app", "pi.coding.app", "tung.coordinator.app", "tung.tutor.app"];
				for (const app of apps)
					nav.innerHTML += `<a style="flex:1" data-studio-app="${app}" href="/?app=${app}">${app.slice(0, 7)}</a>`;
				document.body.append(nav);
			});
		if (!has("studio")) await bar();
		const press = async (selector) => {
			const one = page.locator(selector).filter({ visible: true }).first();
			await one.waitFor({ timeout: 4_000 });
			await one.scrollIntoViewIfNeeded();
			await page.waitForTimeout(250);
			const box = await one.boundingBox();
			const [x, y] = [box.x + Math.min(box.width / 2, 120), box.y + box.height / 2];
			// A finger stays down for a moment; Safari's engine takes a script's only as a mouse.
			return async () => {
				if (webkit) return page.mouse.click(x, y, { delay: FINGER });
				await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
				await new Promise((next) => setTimeout(next, FINGER));
				await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			};
		};
		const ready = async (how) => {
			if (how === undefined) return;
			if (how === "Escape") {
				await page.keyboard.press("Escape");
				await page.waitForTimeout(900);
			} else if (how === "more") {
				const more = page.locator("[data-studio-rises] > button");
				if ((await page.locator(`[data-studio-card="${made.short}"]`).count()) === 0) await more.tap();
				await page.waitForTimeout(600);
			} else if (how === "list") {
				if ((await page.locator("[data-coordinator-back]").count()) === 0) return;
				await (await press("[data-coordinator-back]"))();
				await page.waitForTimeout(900);
			} else if (how === "tabs") {
				for (const nth of [0, 1]) {
					if ((await page.locator("[data-coding-chip]").count()) > nth + 1) continue;
					await (await press(TITLE))();
					await page.waitForTimeout(1_200);
					await page.getByRole("dialog").getByText(["Files", "Changes"][nth], { exact: true }).tap();
					await page.waitForTimeout(1_500);
				}
				await (await press(chip(1)))();
				await page.waitForTimeout(1_500);
			} else {
				await (await press(how))();
				await page.waitForTimeout(1_200);
			}
		};
		for (const visit of ["first", "back"])
			for (const [what, at, there, how] of STEPS) {
				if (only !== undefined && !only.includes(what) && process.env.PATHS === undefined) continue;
				try {
					await ready(how);
					const go = await press(at);
					await page.evaluate((there) => window.__watch(there), there);
					await go();
					const seen = await page.evaluate(() => window.__seen);
					const visits = all[what] ?? { first: [], back: [] };
					all[what] = visits;
					visits[visit].push(seen);
					if (process.env.SHOTS && round === 0)
						await page.screenshot({ path: `${process.env.SHOTS}/${visit}-${what.replace(/\W+/g, "-")}.png` });
				} catch (error) {
					if (round === 0) console.error(`${visit} ${what}: ${String(error).split("\n")[0]}`);
				}
			}
		await page.close();
	}
	const of = (list, key) => {
		const sorted = list.map((each) => each[key] ?? 8000).sort((a, b) => a - b);
		return `${Math.round(sorted[sorted.length >> 1])} (${Math.round(sorted.at(-1))})`.padEnd(12);
	};
	console.log(
		`${webkit ? "WebKit" : `Chromium, ${slow} times slower`}, ${far > 0 ? `Pi ${far} ms away, ` : ""}${rounds} rounds, load ${load.toFixed(1)} → ${os.loadavg()[0].toFixed(1)}; median (worst) in ms`,
	);
	console.log("".padEnd(42), ["sign", "there", "still", "long tasks"].map((each) => each.padEnd(12)).join(" "));
	for (const [what, visits] of Object.entries(all))
		for (const [visit, list] of Object.entries(visits).filter(([, list]) => list.length > 0))
			console.log(
				`${what}, ${visit}`.padEnd(42),
				["sign", "there", "still", "busy"].map((key) => of(list, key)).join(" "),
			);
	if (errors.length > 0) console.log("errors:", [...new Set(errors)].join("\n"));
	if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(all));
	await browser.close();
})().catch((error) => {
	console.error(String(error).slice(0, 800));
	process.exit(1);
});
