// Walks Pi: from every screen each control is pointed at, focused by the keyboard and pressed. What follows is kept as a
// picture, read against the look's scale, scrolled to its end, and walked in turn. docs/walk.md says how to run it.
//   node test/walk/crawl.cjs <phone|desktop> [depth 1] [pages at once 2] ["Home|Chat": only these screens]
// SCHEME=dark, LOOK=1 (pictures and scale only, nothing pressed), ENGINE=chromium, WALK_OUT=<folder>.
const { fs, pw, made, storage, topic, launch, OUT } = require("./common.cjs");
const [device = "desktop", depth = "1", workers = "2", ONLY] = process.argv.slice(2);
const [out, DEPTH, WORKERS, ls] = [OUT, +depth, +workers, storage];
const phone = device === "phone";
fs.mkdirSync(`${out}/${device}`, { recursive: true });
const C = "pi.coding.app";
const at = (id, rest = "") => `/at/w/${id}${rest}?app=${C}`;
const SCREENS = [
	["Home", "/?app=tung.studio.home"],
	["Chat", at(made.chat)],
	["Chat with replies", at(made.link)],
	["Chat, agent working", at(made.region)],
	["Chat with a card", at(made.loose)],
	["Chat, nothing said", at(made.loose2)],
	["Chat with drawn answers", at(made.drawn)],
	["Chat that failed", at(made.fails)],
	["Chat with a question", at(made.region2)],
	["Chat with an approval", at(made.cleanup)],
	["Long chat", at(made.many)],
	["New session", `/?app=${C}`],
	["Project", at(made.storefront)],
	["Document", at(made.storefront, `/t/${made.notes}`)],
	["Inbox", `/-/~inbox?app=${C}`],
	["Settings", at(made.pi, "/-/~settings")],
	["Project settings", at(made.storefront, "/-/~settings")],
	["Session settings", at(made.chat, "/-/~settings")],
	["Plugins", "/?app=pi.chrome.plugins"],
	["Plugin", "/-/plugin/tung.studio?app=pi.chrome.plugins"],
	["Policy", "/-/policy?app=pi.chrome.plugins"],
	["Tutor", "/?app=tung.tutor.app"],
	["Tutor topic", topic],
	["Your account", `/?app=${C}&modal=pi.chrome.me`],
	["Preferences", `/?app=${C}&modal=pi.chrome.me/preferences`],
	["Keyboard shortcuts", `/?app=${C}&modal=pi.chrome.me/keys`],
	["Sign-ins", `/?app=${C}&modal=pi.chrome.me/sign-ins`],
].filter(([n]) => !ONLY || ONLY.split("|").includes(n));
const NAMES = [
	"Cart drawer flickers in Safari",
	"Can I use pi roam on multiple machines and for both personal and professional",
	"Compare standing desks",
	"Add Apple Pay to checkout",
	"Roll out the new region",
	"Rotate the staging certificates",
	"Rewrite the onboarding page",
	"https://x.com/lh________hl/status/2135557977239089447 sounds like a good plugin",
	"Checkout flow",
	"Launch notes",
	"storefront",
	"handbook",
	"infra",
	"System programming",
	"System Programming",
];
const raw = (t) => (t ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
const generic = (t) => {
	t = (t ?? "").replace(/\s+/g, " ").trim();
	for (const n of NAMES) t = t.split(n).join("‹name›");
	return t
		.replace(/\d+(\.\d+)?/g, "#")
		.replace(/now|just now/g, "#")
		.slice(0, 60);
};
// What is not pressed here: it would end the walk or change what the others look at. Walked on their own after.
const LATER =
	/^(archive|delete|delete…|deutsch|english|allow|install|disconnect|remove|remove…|sign out|log out|restart|stop|unpin|pin|leave|hide the sidebar|show the sidebar|disable here|enable here|turn off|turn on|apply|check now|update|start fresh|empty|revoke|send|begin|continue|override here|move…|make|create)/i;
const SIZES = phone ? [12, 14, 16, 17, 18, 22, 26] : [12, 13, 15, 17, 20, 26];
const RADII = [0, 2, 3, 4, 5, 6, 8, 14, 18, 20, 22];
const READ = ([SIZES, RADII, phone]) => {
	const flaws = [];
	const seen = new Set();
	const say = (k, w) => {
		const key = k + w;
		if (!seen.has(key)) {
			seen.add(key);
			flaws.push([k, w]);
		}
	};
	const vis = (e) => {
		const r = e.getBoundingClientRect();
		if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth)
			return false;
		if (e.closest("[inert],[aria-hidden=true][hidden]")) return false;
		for (let a = e; a; a = a.parentElement) {
			const s = getComputedStyle(a);
			if (s.visibility === "hidden" || +s.opacity < 0.06 || s.contentVisibility === "hidden") return false;
		}
		return true;
	};
	const name = (e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
	if (document.documentElement.scrollWidth > innerWidth + 1)
		say("runs off the side", `${document.documentElement.scrollWidth - innerWidth}px`);
	const lum = (c) => {
		const f = (v) => {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
		};
		return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
	};
	const cv = document.createElement("canvas");
	cv.width = cv.height = 1;
	const cx = cv.getContext("2d", { willReadFrequently: true });
	const memo = {};
	const rgba = (c) =>
		// biome-ignore lint/suspicious/noAssignInExpressions: kept once worked out.
		(memo[c] ??= (() => {
			cx.clearRect(0, 0, 1, 1);
			cx.fillStyle = c;
			cx.fillRect(0, 0, 1, 1);
			const d = cx.getImageData(0, 0, 1, 1).data;
			return [d[0], d[1], d[2], d[3] / 255];
		})());
	const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
	const ground = (e) => {
		const stack = [];
		for (let a = e; a; a = a.parentElement) {
			const s = getComputedStyle(a);
			const c = rgba(s.backgroundColor);
			if (c[3] > 0) stack.push(c);
			if (c[3] >= 0.999) break;
		}
		let b = [255, 255, 255, 1];
		for (const c of stack.reverse()) b = over(c, b);
		return b;
	};
	const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	while (w.nextNode()) {
		const t = w.currentNode.textContent.trim();
		if (!t) continue;
		const e = w.currentNode.parentElement;
		if (!e || ["SCRIPT", "STYLE", "TEMPLATE"].includes(e.tagName) || !vis(e)) continue;
		const r = document.createRange();
		r.selectNodeContents(w.currentNode);
		const b = r.getBoundingClientRect();
		if (b.width < 4 || b.height < 6) continue;
		const s = getComputedStyle(e);
		const z = Math.round(parseFloat(s.fontSize) * 10) / 10;
		const code = /mono/i.test(s.fontFamily) || e.closest("pre,code,kbd,.cm-editor,[class*=xterm]");
		if (!code && !SIZES.some((v) => Math.abs(v - z) < 0.3))
			say("text size off the scale", `${z}px “${t.slice(0, 30)}”`);
		if (!["400", "500", "600"].includes(s.fontWeight) && !e.closest(".katex"))
			say("weight off the scale", `${s.fontWeight} “${t.slice(0, 30)}”`);
		const g = ground(e),
			c = over(rgba(s.color), g),
			L = [lum(c), lum(g)].sort((a, b) => b - a),
			k = (L[0] + 0.05) / (L[1] + 0.05);
		const dis = e.closest(":disabled,[aria-disabled=true],[data-disabled]");
		if (k < 4.4 && !dis && !e.closest("[class*=placeholder],[class*=fade]"))
			say("hard to read", `${k.toFixed(1)} to 1 “${t.slice(0, 30)}”`);
		const o = e;
		if (
			/hidden|clip/.test(s.overflowX) &&
			s.textOverflow !== "ellipsis" &&
			o.scrollWidth > o.clientWidth + 2 &&
			s.webkitLineClamp === "none" &&
			s.maskImage === "none" &&
			!e.closest("[class*=ticker],[data-coding-strip],pre")
		)
			say("words cut off", `“${t.slice(0, 40)}”`);
	}
	const layer = [
		...document.querySelectorAll("[role=menu],[role=dialog],[role=listbox],[class*=popover-module_popup]"),
	]
		.filter(vis)
		.at(-1);
	const clipped = (e, x, y) => {
		for (let a = e.parentElement; a; a = a.parentElement) {
			const s = getComputedStyle(a);
			if (/auto|scroll|hidden|clip/.test(s.overflowY + s.overflowX)) {
				const r = a.getBoundingClientRect();
				if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true;
			}
		}
		return false;
	};
	for (const e of document.querySelectorAll(
		"button,a[href],[role=tab],[role=menuitem],[role=switch],[role=combobox],[role=option],input:not([type=hidden]),textarea,[contenteditable=true]",
	)) {
		if (!vis(e)) continue;
		const r = e.getBoundingClientRect(),
			s = getComputedStyle(e);
		const inText = e.closest("p,li,[data-transcript-markdown]") && e.tagName === "A";
		const rad = parseFloat(s.borderTopLeftRadius);
		if (!s.borderTopLeftRadius.includes("%") && rad < 90 && !RADII.some((v) => Math.abs(v - rad) < 0.6))
			say("corner off the scale", `${rad}px ${name(e)}`);
		const x = Math.min(innerWidth - 2, Math.max(1, r.left + r.width / 2)),
			y = Math.min(innerHeight - 2, Math.max(1, r.top + r.height / 2));
		if ((layer && !layer.contains(e)) || clipped(e, x, y)) continue;
		const h = document.elementFromPoint(x, y);
		if (
			h &&
			!(e.contains(h) || h.contains(e)) &&
			r.top >= 0 &&
			r.bottom <= innerHeight &&
			!e.disabled &&
			!h.closest("label")?.contains(e) &&
			!e.closest("[class*=_rail_line]")?.contains(h) &&
			!e.closest("[class*=_rows_item]")?.contains(h) &&
			!e.closest("[class*=file-card]")?.contains(h)
		)
			say(
				"covered by something",
				name(e) +
					" ← " +
					(h.className?.baseVal ?? h.className ?? h.tagName)
						.toString()
						.replace(/chord_[a-z0-9]+_/g, "")
						.slice(0, 40),
			);
		if (phone && !inText && !e.matches("input,textarea,[contenteditable]")) {
			const mid = (dx, dy) => {
				const q = document.elementFromPoint(x + dx, y + dy);
				return q && (e.contains(q) || q === e || (q.contains(e) && q.closest("button,a") === e));
			};
			let hgt = 0;
			for (let d = -22; d <= 22; d += 2) if (mid(0, d)) hgt += 2;
			if (r.top > 24 && r.bottom < innerHeight - 24 && hgt < 32)
				say("small for a finger", `${hgt}px tall: ${name(e)}`);
		}
	}
	for (const e of document.querySelectorAll("svg")) {
		if (
			!vis(e) ||
			e.closest(
				"[data-studio-creature],[data-transcript-markdown],[class*=canvas],[class*=board],[data-color-scheme] [class*=logo]",
			)
		)
			continue;
		const b = e.getBoundingClientRect();
		const wd = Math.round(b.width);
		if (b.width === b.height && wd > 10 && wd < 40 && ![12, 14, 16, 18, 20, 24].includes(wd))
			say("icon size off the scale", `${wd}px in ${name(e.closest("button,a") ?? e.parentElement)}`);
	}
	return flaws;
};
const FIND = () => {
	for (const e of document.querySelectorAll("[data-walk]")) e.removeAttribute("data-walk");
	const vis = (e) => {
		const r = e.getBoundingClientRect();
		if (r.width < 4 || r.height < 4) return false;
		for (let a = e; a; a = a.parentElement) {
			const s = getComputedStyle(a);
			if (s.visibility === "hidden" || s.contentVisibility === "hidden" || s.display === "none") return false;
		}
		return !e.closest("[inert]");
	};
	const top =
		[...document.querySelectorAll("[role=menu],[role=dialog],[role=listbox],[class*=popover-module_popup]")]
			.filter(vis)
			.at(-1) ?? document;
	const all = [
		...top.querySelectorAll(
			"button,a[href],[role=tab],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=switch],[role=combobox],[role=option],[role=treeitem],[role=separator][tabindex],input:not([type=hidden]),textarea,[contenteditable=true],summary",
		),
	].filter(vis);
	return all.map((e, i) => {
		e.setAttribute("data-walk", i);
		const cls = [...e.classList]
			.map((c) => c.replace(/^chord_[a-z0-9]+_/, "").replace(/__.*$/, ""))
			.slice(0, 2)
			.join(".");
		const data = [...e.attributes]
			.filter(
				(a) => a.name.startsWith("data-") && !/walk|base-ui|id$|density|hierarchy|semantic|popup-open/.test(a.name),
			)
			.map((a) => a.name)
			.sort()
			.join(",");
		return {
			i,
			tag: e.tagName.toLowerCase(),
			role: e.getAttribute("role"),
			label:
				(e.getAttribute("aria-label") ?? e.textContent ?? e.getAttribute("placeholder") ?? "")
					.replace(/\s+/g, " ")
					.trim() ||
				e.getAttribute("placeholder") ||
				e.title ||
				"",
			cls,
			data,
			current: e.matches(
				"[aria-current],[aria-selected=true],[aria-pressed=true],[data-active],[data-current],[aria-checked=true]",
			),
			off: !!(e.disabled || e.getAttribute("aria-disabled") === "true"),
			text: e.matches("input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable]"),
			blank:
				e.target === "_blank" ||
				(/^https?:/.test(e.getAttribute("href") ?? "") && !e.href.startsWith(location.origin)),
		};
	});
};
const WHAT = () => {
	const vis = (e) => {
		const r = e.getBoundingClientRect();
		return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== "hidden";
	};
	const open = [
		...document.querySelectorAll(
			"[role=menu],[role=dialog],[role=listbox],[class*=popover-module_popup],[class*=tooltip-module_popup]",
		),
	]
		.filter(vis)
		.map(
			(e) =>
				e.getAttribute("role") +
				":" +
				(e.getAttribute("aria-label") ?? e.querySelector("h1,h2,h3")?.textContent ?? e.textContent.slice(0, 30)),
		);
	return {
		url:
			location.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "*") +
			(new URLSearchParams(location.search).get("app") ?? "") +
			(new URLSearchParams(location.search).get("modal") ?? "") +
			location.pathname.split("/-/")[1],
		open,
		panes: [...document.querySelectorAll("[data-pane-body],[data-coding-chip]")].length,
		html: document.body.innerHTML.length,
		text: document.body.innerText.length,
		active: document.activeElement?.tagName + (document.activeElement?.className ?? "").toString().slice(0, 40),
		on: document.querySelectorAll(
			"[aria-checked=true],[aria-pressed=true],[aria-expanded=true],[aria-selected=true],[data-current]",
		).length,
	};
};
const LOOKS = (i) => {
	const e = document.querySelector(`[data-walk="${i}"]`);
	if (!e) return "";
	const out = [];
	for (let a = e, n = 0; a && n < 4; a = a.parentElement, n++)
		for (const p of [null, "::before", "::after"]) {
			const s = getComputedStyle(a, p);
			out.push(
				[
					s.textDecorationColor,
					s.textDecorationThickness,
					s.filter,
					s.backgroundColor,
					s.backgroundImage.slice(0, 40),
					s.color,
					s.boxShadow,
					s.outlineStyle === "none" ? "" : s.outlineColor + s.outlineWidth,
					s.opacity,
					s.textDecorationLine,
					s.borderColor,
					s.translate,
					s.scale,
					s.visibility,
				].join(";"),
			);
		}
	for (const k of e.children) out.push(getComputedStyle(k).color + getComputedStyle(k).textDecorationLine);
	return out.join("|");
};
const RING = ([i, rest]) => {
	const now = LOOKS_(i);
	if (now !== rest && /rgb|oklch/.test(now)) return true;
	const e = document.querySelector(`[data-walk="${i}"]`);
	if (!e) return false;
	const has = (s) => s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1 && !/, 0\)$/.test(s.outlineColor);
	for (let a = e, n = 0; a && n < 5; a = a.parentElement, n++)
		for (const p of [null, "::before", "::after"]) if (has(getComputedStyle(a, p))) return true;
	return false;
};
(async () => {
	const b = await launch();
	const steps = [];
	const flaws = {};
	const done = new Set();
	const states = new Set();
	const queue = SCREENS.map(([n, u]) => ({ screen: n, url: u, path: [], depth: 0 }));
	let shot = 0,
		active = 0;
	const t0 = Date.now();
	const flaw = (where, list) => {
		for (const [k, w] of list) {
			flaws[k] ??= {};
			const what = /size|weight|corner|read|finger/.test(k) ? raw(w) : generic(w);
			flaws[k][what] ??= new Set();
			flaws[k][what].add(where);
		}
	};
	const settle = async (p, ms = 380) => {
		await p.waitForTimeout(ms);
	};
	const goTo = async (p, st) => {
		if (p.url().startsWith(made.origin))
			await p
				.evaluate((l) => {
					localStorage.clear();
					for (const [k, v] of l) localStorage.setItem(k, v);
				}, ls)
				.catch(() => {});
		await p.goto(made.origin + st.url, { waitUntil: "load" });
		await p
			.waitForFunction(
				() =>
					document.querySelector("main") && !/^\s*(Loading…?)?\s*$/.test(document.querySelector("main").innerText),
				null,
				{ timeout: 8000 },
			)
			.catch(() => {});
		await p
			.waitForFunction(() => !document.querySelector("[class*=skeleton]"), null, { timeout: 9000 })
			.catch(() => {});
		await settle(p, 750);
		for (const a of st.path) {
			const all = await p.evaluate(FIND);
			const loose = (x) => x.split("#").slice(0, 4).join("#");
			const found =
				all.find((e) => sig(e) === a.sig) ??
				all.find(
					(e) => loose(sig(e)) === loose(a.sig) && generic(e.label).slice(0, 6) === (a.label ?? "").slice(0, 6),
				);
			if (!found) return false;
			await p
				.locator(`[data-walk="${found.i}"]`)
				.first()
				.click({ timeout: 2500, force: false })
				.catch(async () => p.evaluate((i) => document.querySelector(`[data-walk="${i}"]`)?.click(), found.i));
			await settle(p, 520);
		}
		return true;
	};
	const sig = (e) => [e.tag, e.role, e.cls, e.data, generic(e.label)].join("#");
	const snap = async (p, _tag) => {
		const f = `${device}/${String(++shot).padStart(4, "0")}.png`;
		await p.screenshot({ path: `${out}/${f}` }).catch(() => {});
		return f;
	};
	const fresh = async () => {
		const c = await b.newContext(
			phone
				? {
						viewport: { width: 390, height: 780 },
						deviceScaleFactor: 2,
						isMobile: true,
						hasTouch: true,
						userAgent: pw.devices["iPhone 15"].userAgent,
						colorScheme: process.env.SCHEME ?? "light",
					}
				: {
						viewport: { width: 1304, height: 833 },
						deviceScaleFactor: 1,
						colorScheme: process.env.SCHEME ?? "light",
					},
		);
		const p = await c.newPage();
		p.errs = [];
		p.on("filechooser", () => {
			p.chooser = true;
		});
		p.on("pageerror", (e) => p.errs.push(String(e).slice(0, 200)));
		c.on("page", (q) => q !== p && q.close().catch(() => {}));
		await p.goto(`${made.origin}/_pi-roam/signed-in`);
		await p.evaluate((l) => {
			for (const [k, v] of l) localStorage.setItem(k, v);
		}, ls);
		return p;
	};
	const visit = async (p, st) => {
		if (!(await goTo(p, st))) return;
		const here = [st.screen, ...st.path.map((a) => a.label || a.sig.split("#")[2])].join(" › ");
		const first = await p.evaluate(WHAT);
		const key = [
			first.url,
			first.open.map(generic).join(),
			first.panes,
			st.path.length ? generic(st.path.at(-1).label) : st.screen,
		].join("|");
		if (states.has(key)) return;
		states.add(key);
		flaw(here, await p.evaluate(READ, [SIZES, RADII, phone]));
		steps.push({ kind: "screen", where: here, img: await snap(p) });
		// To the end of whatever scrolls.
		const ends = await p.evaluate(() => {
			const s = [...document.querySelectorAll("*")].filter(
				(e) =>
					/auto|scroll/.test(getComputedStyle(e).overflowY) &&
					e.scrollHeight > e.clientHeight + 8 &&
					e.clientHeight > 80 &&
					e.clientWidth > 120,
			);
			return s.slice(0, 4).map((e, i) => {
				e.setAttribute("data-scroll", i);
				return { i, h: e.scrollHeight, c: e.clientHeight };
			});
		});
		for (const s of ends) {
			const pages = Math.min(6, Math.ceil(s.h / s.c));
			for (let n = 1; n < pages; n++) {
				await p.evaluate(
					([i, n]) => {
						const e = document.querySelector(`[data-scroll="${i}"]`);
						if (e) e.scrollTop = n * e.clientHeight;
					},
					[s.i, n],
				);
				await settle(p, 160);
				flaw(`${here}, scrolled`, await p.evaluate(READ, [SIZES, RADII, phone]));
				steps.push({ kind: "scroll", where: here, img: await snap(p), note: `${n + 1} of ${pages}` });
			}
			const end = await p.evaluate((i) => {
				const e = document.querySelector(`[data-scroll="${i}"]`);
				if (!e) return true;
				e.scrollTop = 1e6;
				return e.scrollTop + e.clientHeight >= e.scrollHeight - 2;
			}, s.i);
			if (!end) flaw(here, [["does not scroll to its end", here]]);
			await p.evaluate((i) => {
				const e = document.querySelector(`[data-scroll="${i}"]`);
				if (e) e.scrollTop = 0;
			}, s.i);
		}
		const all = await p.evaluate(FIND);
		const todo = [];
		for (const e of all) {
			const k = [st.path.length ? first.open.map(generic).join() || first.url : "", sig(e)].join("@");
			if (done.has(k)) continue;
			done.add(k);
			todo.push(e);
		}
		if (process.env.LOOK) return;
		let clean = true;
		for (const e of todo) {
			const s = sig(e);
			const what = e.label || e.cls;
			const step = { kind: "press", where: here, what: what.slice(0, 80), role: e.role ?? e.tag };
			try {
				if (!clean) {
					await goTo(p, st);
				}
				const now = (await p.evaluate(FIND)).find((x) => sig(x) === s);
				if (!now) {
					step.result = "not there on return";
					steps.push(step);
					clean = false;
					continue;
				}
				const loc = p.locator(`[data-walk="${now.i}"]`).first();
				await loc.scrollIntoViewIfNeeded({ timeout: 1200 }).catch(() => {});
				// Pointed at.
				if (!phone && !e.off) {
					await p.mouse.move(2, 830);
					await settle(p, 60);
					const rest = await p.evaluate(LOOKS, now.i);
					await loc.hover({ timeout: 1200, force: true }).catch(() => {});
					await settle(p, 230);
					step.hover = (await p.evaluate(LOOKS, now.i)) !== rest;
					const box = await loc.boundingBox().catch(() => null);
					if (box?.width) step.hoverImg = await crop(p, box);
					if (!step.hover && !e.text && !e.current) flaw(here, [["no answer to the pointer", what.slice(0, 50)]]);
				}
				// Reached by the keyboard.
				if (!phone && !e.off) {
					await p.mouse.move(2, 830);
					await p.keyboard.press("Shift");
					await settle(p, 200);
					const calm = await p.evaluate(LOOKS, now.i);
					await p.evaluate(
						(i) => document.querySelector(`[data-walk="${i}"]`)?.focus({ focusVisible: true }),
						now.i,
					);
					await settle(p, 120);
					const got = await p.evaluate((i) => {
						const e = document.querySelector(`[data-walk="${i}"]`);
						return e === document.activeElement || e?.contains(document.activeElement);
					}, now.i);
					if (got) {
						step.focus = e.text
							? true
							: await p.evaluate(
									`(() => { const LOOKS_ = ${LOOKS}; return (${RING})(${JSON.stringify([now.i, calm])}); })()`,
								);
						const box = await loc.boundingBox().catch(() => null);
						if (box?.width) step.focusImg = await crop(p, box);
						if (!step.focus) flaw(here, [["no ring on the keyboard's focus", what.slice(0, 50)]]);
					}
				}
				if (e.off) {
					step.result = "off, as it should be";
					steps.push(step);
					continue;
				}
				if (e.blank) {
					step.result = "opens another site";
					steps.push(step);
					continue;
				}
				if (/language/i.test(here) || LATER.test(what)) {
					step.result = "pressed in the second walk";
					step.later = true;
					steps.push(step);
					continue;
				}
				const before = await p.evaluate(WHAT);
				p.errs.length = 0;
				p.chooser = false;
				if (e.text) {
					await loc.click({ timeout: 2000 }).catch(() => {});
					await p.keyboard.type("ap");
				} else
					await loc.click({ timeout: 2500 }).catch(async (err) => {
						step.blocked = String(err)
							.split("\n")
							.find((l) => /intercepts|outside|not stable|not visible/.test(l))
							?.trim();
						await p.evaluate((i) => document.querySelector(`[data-walk="${i}"]`)?.click(), now.i);
					});
				await settle(p, 620);
				const after = await p.evaluate(WHAT);
				step.img = await snap(p);
				const read = await p.evaluate(READ, [SIZES, RADII, phone]);
				flaw(`${here} › ${what.slice(0, 40)}`, read);
				step.result =
					after.url !== before.url
						? `goes to ${after.url.replace("undefined", "")}`
						: after.open.join() !== before.open.join()
							? after.open.length > before.open.length
								? `opens ${after.open.at(-1).slice(0, 50)}`
								: "closes"
							: after.panes !== before.panes
								? "opens a view"
								: after.html !== before.html || after.on !== before.on || after.text !== before.text
									? "changes the page"
									: p.chooser
										? "asks for a file"
										: after.active !== before.active
											? "takes the focus"
											: e.current
												? "is on already"
												: "nothing";
				if (step.result === "nothing" && !e.text) flaw(here, [["press does nothing", what.slice(0, 50)]]);
				if (step.blocked) flaw(here, [["press is blocked", `${what.slice(0, 40)}: ${step.blocked.slice(0, 80)}`]]);
				if (p.errs.length) {
					step.error = p.errs[0];
					flaw(here, [["page error", p.errs[0]]]);
				}
				if (e.role === "switch" && step.result === "changes the page") {
					await loc.click({ timeout: 2000 }).catch(() => {});
					await settle(p, 500);
					step.result = "turns over, and back";
				}
				steps.push(step);
				clean = false;
				if (
					st.depth < DEPTH &&
					!e.text &&
					after.url === before.url &&
					(after.open.length > before.open.length || after.panes !== before.panes)
				)
					queue.push({
						...st,
						path: [...st.path, { sig: s, label: generic(what).slice(0, 30) }],
						depth: st.depth + 1,
					});
				else if (
					st.depth < DEPTH &&
					after.url !== before.url &&
					!SCREENS.some(([, u]) => made.origin + u === p.url())
				) {
					const u = p.url().replace(made.origin, "");
					queue.push({ screen: `${here} › ${generic(what).slice(0, 30)}`, url: u, path: [], depth: st.depth + 1 });
				}
			} catch (err) {
				step.result = `could not be walked: ${String(err).slice(0, 100)}`;
				steps.push(step);
				clean = false;
			}
		}
	};
	const crop = async (p, box) => {
		const v = p.viewportSize();
		const x = Math.max(0, box.x - 14),
			y = Math.max(0, box.y - 14);
		const clip = {
			x,
			y,
			width: Math.min(360, v.width - x, box.width + 28),
			height: Math.min(90, v.height - y, box.height + 28),
		};
		if (clip.width < 8 || clip.height < 8 || y > v.height) return;
		const f = `${device}/c${String(++shot).padStart(4, "0")}.png`;
		await p.screenshot({ path: `${out}/${f}`, clip }).catch(() => {});
		return f;
	};
	const save = () =>
		fs.writeFileSync(
			`${out}/${device}.json`,
			JSON.stringify(
				{
					steps,
					flaws: Object.fromEntries(
						Object.entries(flaws).map(([k, v]) => [
							k,
							Object.fromEntries(
								Object.entries(v).map(([w, s]) => [
									w,
									[...s].slice(0, 3).concat(s.size > 3 ? [`+${s.size - 3}`] : []),
								]),
							),
						]),
					),
				},
				null,
				1,
			),
		);
	const work = async () => {
		let p = await fresh();
		for (;;) {
			const st = queue.shift();
			if (!st) {
				if (active === 0) break;
				await new Promise((r) => setTimeout(r, 300));
				continue;
			}
			active++;
			try {
				await visit(p, st);
			} catch (e) {
				console.log("!", st.screen, String(e).slice(0, 120));
				p = await fresh();
			}
			active--;
			save();
			console.log(
				`${Math.round((Date.now() - t0) / 1000)}s`,
				steps.length,
				"steps",
				queue.length,
				"left:",
				st.screen,
				st.path.map((a) => a.label).join(" › "),
			);
		}
		await p.context().close();
	};
	await Promise.all(Array.from({ length: WORKERS }, work));
	save();
	console.log(
		"DONE",
		steps.length,
		"steps;",
		Object.entries(flaws)
			.map(([k, v]) => `${k}: ${Object.keys(v).length}`)
			.join(", ") || "no flaws",
	);
	await b.close();
})().catch((e) => {
	console.log("CRASH", e);
	process.exit(1);
});
