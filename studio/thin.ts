// Draws Pi's icons thin, as the bar's at a phone's foot: as one comes onto the page, and before that is painted, its drawing gives
// way to the same icon's in a lighter weight (`thin-drawings.ts`, made by `thin.mjs`). A style sheet could do it (`d`), but an iPhone's
// Safari doesn't know that. React leaves a drawing alone that it doesn't change itself.
import { useLayoutEffect } from "react";
import { DRAWINGS } from "./thin-drawings.ts";

/** As much as every beginning has. */
const KEY = 14;
const byStart = new Map<string, (typeof DRAWINGS)[number][]>();
for (const each of DRAWINGS) byStart.set(each[0].slice(0, KEY), [...(byStart.get(each[0].slice(0, KEY)) ?? []), each]);

/** What was there, for when Studio goes. */
const were = new Map<string, string>();
const DONE = "data-studio-thin";

function draw(path: Element): void {
	const now = path.getAttribute("d");
	const found = now === null ? undefined : byStart.get(now.slice(0, KEY))?.find(([begins]) => now.startsWith(begins));
	if (now === null || found === undefined) return;
	const [, thin, lines] = found;
	were.set(thin, now);
	path.setAttribute(DONE, "");
	path.setAttribute("d", thin);
	path.setAttribute("stroke", "currentColor");
	// The weight is made for 48: with this much more, at 24, it has the line of 1.35 that our own have.
	path.setAttribute("stroke-width", String(lines ?? 10));
	if (lines === undefined) return;
	path.setAttribute("fill", "none");
	path.setAttribute("stroke-linecap", "round");
	path.setAttribute("stroke-linejoin", "round");
	// Ours are 24 by 24, Google's 960 with the origin at the foot.
	path.setAttribute("transform", "translate(0 -960) scale(40)");
}

const ADDED = ["stroke", "stroke-width", "fill", "stroke-linecap", "stroke-linejoin", "transform", DONE];

export function ThinIcons() {
	useLayoutEffect(() => {
		const all = (root: ParentNode) => {
			for (const path of root.querySelectorAll("svg path")) draw(path);
		};
		all(document);
		const comes = new MutationObserver((records) => {
			for (const { type, target, addedNodes } of records)
				if (type === "attributes") {
					if (target instanceof SVGPathElement) draw(target);
				} else
					for (const node of addedNodes)
						if (node instanceof SVGPathElement) draw(node);
						else if (node instanceof Element) all(node);
		});
		comes.observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ["d"] });
		return () => {
			comes.disconnect();
			for (const path of document.querySelectorAll(`[${DONE}]`)) {
				path.setAttribute("d", were.get(path.getAttribute("d") ?? "") ?? "");
				for (const name of ADDED) path.removeAttribute(name);
			}
		};
	}, []);
	return null;
}
