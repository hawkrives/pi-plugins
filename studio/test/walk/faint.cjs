// Every icon on every screen against what it stands on: light and dark, desktop and phone, with words typed and without.
// Names those under 3 to 1. node test/walk/faint.cjs
const { made, launch, signedIn, OUT, PHONE, DESKTOP } = require("./common.cjs");
const C = "?app=pi.coding.app";
const U = [
	["Home", "/?app=tung.studio.home", 1],
	["Chat", `/at/w/${made.chat}${C}`, 1],
	["Replies", `/at/w/${made.link}${C}`],
	["Working", `/at/w/${made.region}${C}`, 1],
	["Card", `/at/w/${made.loose}${C}`],
	["No model", `/at/w/${made.loose2}${C}`],
	["New", `/${C}`, 1],
	["Project", `/at/w/${made.storefront}${C}`],
	["Doc", `/at/w/${made.storefront}/t/${made.notes}${C}`],
	["Inbox", `/-/~inbox${C}`],
	["Settings", `/at/w/${made.pi}/-/~settings${C}`],
	["Plugins", "/?app=pi.chrome.plugins"],
	["Tutor", "/?app=tung.tutor.app"],
	["Account", `/${C}&modal=pi.chrome.me`],
];
const READ = () => {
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
	const rgba = (c) => {
		cx.clearRect(0, 0, 1, 1);
		cx.fillStyle = c;
		cx.fillRect(0, 0, 1, 1);
		const d = cx.getImageData(0, 0, 1, 1).data;
		return [d[0], d[1], d[2], d[3] / 255];
	};
	const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
	const ground = (e) => {
		const st = [];
		for (let a = e; a; a = a.parentElement) {
			for (const p of ["::before", null]) {
				const s = getComputedStyle(a, p);
				if (p && (s.content === "none" || s.content === "normal")) continue;
				const c = rgba(s.backgroundColor);
				if (c[3] > 0) st.push(c);
				if (c[3] >= 0.999) return st.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]);
			}
		}
		return st.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]);
	};
	const out = [];
	for (const s of document.querySelectorAll("svg")) {
		const r = s.getBoundingClientRect();
		if (
			r.width < 6 ||
			r.bottom < 0 ||
			r.top > innerHeight ||
			s.closest("[data-studio-creature],[class*=canvas],[class*=dial],[inert]")
		)
			continue;
		if (getComputedStyle(s).visibility === "hidden") continue;
		const off = s.closest(":disabled,[aria-disabled=true],[data-disabled]");
		let op = 1;
		for (let a = s; a; a = a.parentElement) op *= +getComputedStyle(a).opacity;
		if (op < 0.1) continue;
		const shape =
			[...s.querySelectorAll("path,rect,circle")].find((e) => !/none/.test(getComputedStyle(e).fill)) ??
			s.querySelector("path,rect,circle,line,polyline");
		if (!shape) continue;
		const q = getComputedStyle(shape);
		const paint = q.fill !== "none" ? q.fill : q.stroke;
		if (/url|none/.test(paint)) continue;
		const g = ground(s.parentElement);
		const c = rgba(paint);
		c[3] *= op;
		const f = over(c, g);
		const L = [lum(f), lum(g)].sort((a, b) => b - a);
		const k = (L[0] + 0.05) / (L[1] + 0.05);
		const h = s.closest("button,a,[role=button]");
		if (k < 3 && !off)
			out.push(
				k.toFixed(1) +
					" " +
					(h?.getAttribute("aria-label") ?? h?.textContent ?? s.parentElement.textContent)
						.replace(/\s+/g, " ")
						.trim()
						.slice(0, 34) +
					" " +
					paint,
			);
	}
	return [...new Set(out)];
};
(async () => {
	const b = await launch();
	const all = {};
	for (const ph of [false, true])
		for (const scheme of ["light", "dark"]) {
			const p = await signedIn(b, { ...(ph ? PHONE : DESKTOP), colorScheme: scheme });
			for (const [n, u, type] of U) {
				await p.goto(made.origin + u);
				await p.waitForTimeout(1900);
				const say = (w, l) => {
					for (const x of l) {
						const what = x.replace(/oklab.*|rgb.*/, "").trim();
						all[what] ??= [];
						all[what].push(`${w} ${scheme} ${ph ? "phone" : "desktop"} ${x.match(/(oklab|rgb).*/)?.[0] ?? ""}`);
					}
				};
				say(n, await p.evaluate(READ));
				if (type) {
					await p.click("[data-composer-field] [contenteditable], [data-composer-field] textarea");
					await p.keyboard.type("Hello");
					await p.waitForTimeout(400);
					say(`${n}, typed`, await p.evaluate(READ));
					if (n === "Chat") await p.screenshot({ path: `${OUT}/send-${scheme}-${ph ? "p" : "d"}.png` });
					await p.keyboard.press("Meta+a");
					await p.keyboard.press("Backspace");
				}
			}
			await p.context().close();
		}
	for (const [k, v] of Object.entries(all).sort()) console.log(k.padEnd(44), `${v.length}×`, v[0]);
	console.log(Object.keys(all).length, "kinds too faint");
	await b.close();
})();
