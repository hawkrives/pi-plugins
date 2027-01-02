// What lies over the page comes and goes with a movement. Elanor's sheets and dialogs have their own, but one that is
// put on the page open already, or taken off it still open, never runs it: it is there, or gone, within a frame. Most
// of Pi's are (a row's menu, search, the account), and any plugin's may be. Those are found here as they are put in and
// taken out; one that moves by itself says so by an attribute and is left to it.
import { useEffect } from "react";
import "./sheets.module.css";

const PORTAL = "data-base-ui-portal";
const LEAVING = "data-studio-leaving";
const OVER = '[class*="drawer-module_popup"], [class*="modal-module_popup"], [class*="search-dialog-module_popup"]';

const RISE = { duration: 240, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "backwards" } as const;
const FALL = { duration: 180, easing: "cubic-bezier(0.32, 0, 0.67, 0.4)", fill: "forwards" } as const;
const COME = { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" } as const;
const GO = { duration: 140, easing: "ease", fill: "forwards" } as const;

const isPortal = (node: Node): node is Element => node instanceof Element && node.hasAttribute(PORTAL);
const isOwn = (node: Node): node is HTMLElement =>
	node instanceof HTMLElement && !node.hasAttribute(PORTAL) && !node.hasAttribute(LEAVING);
const isSheet = (over: Element) => over.className.includes("drawer-module_popup");
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The sheet or dialog among `nodes`, if it is as `state` says. */
function overIn(nodes: readonly HTMLElement[], state: string): HTMLElement | undefined {
	for (const node of nodes) {
		const over = node.matches(OVER) ? node : node.querySelector<HTMLElement>(OVER);
		if (over?.matches(state)) return over;
	}
	return undefined;
}

/** There at once: one that comes by itself starts from somewhere. */
const COMING = "[data-open]:not([data-starting-style])";
/** Taken off as it stood or was pulled to: one that goes by itself is closed by then. */
const GOING = "[data-open]";

/** What is put on the page in `nodes` comes: a sheet from the edge it stands on, a dialog out of the page. */
function come(nodes: readonly HTMLElement[], over: HTMLElement): void {
	for (const node of nodes) if (!node.contains(over)) node.animate([{ opacity: 0 }, {}], { ...COME, easing: "ease" });
	if (!isSheet(over)) over.animate([{ opacity: 0, scale: 0.97 }, {}], COME);
	// A phone scrolls to a field that takes the focus, so a sheet with one never stands off the screen.
	else if (over.querySelector("input, textarea") !== null)
		over.animate([{ opacity: 0, translate: "0 32px" }, {}], { ...RISE, duration: 200 });
	else over.animate([{ translate: "0 100%" }, {}], RISE);
}

/** What was taken off the page in `nodes` is put back for a moment, dead to every key and reader, to go as it came. */
function go(nodes: readonly HTMLElement[], over: HTMLElement, read: number): void {
	const last = document.createElement("div");
	last.inert = true;
	last.setAttribute("aria-hidden", "true");
	last.setAttribute(LEAVING, "");
	// Whoever asks for an open sheet finds none.
	for (const { name } of [...over.attributes])
		if (name === "id" || name === "role" || /^data-(?!swipe-direction|open)/.test(name)) over.removeAttribute(name);
	last.append(...nodes);
	document.body.append(last);
	over.scrollTop = read;
	for (const node of nodes) if (!node.contains(over)) node.animate([{}, { opacity: 0 }], { ...GO, duration: 200 });
	const going = isSheet(over)
		? over.animate([{}, { translate: "0 100%" }], FALL)
		: over.animate([{}, { opacity: 0, scale: 0.98 }], GO);
	const end = () => last.remove();
	going.onfinish = end;
	// A page never drawn (a hidden tab) ends no animation.
	setTimeout(end, 600);
}

export function SheetsMove() {
	useEffect(() => {
		// How far a sheet was read: off the page it forgets.
		const read = new WeakMap<Element, number>();
		const scrolled = ({ target }: Event) => {
			if (target instanceof Element && target.matches(OVER)) read.set(target, target.scrollTop);
		};
		// A layer's holder stands in the page, or in the layer it was opened from.
		const holders = new Map<Node, MutationObserver>();
		const heard = (records: readonly MutationRecord[]) => {
			const added = records.flatMap((record) => [...record.addedNodes]);
			const removed = records.flatMap((record) => [...record.removedNodes]);
			for (const node of added) if (isPortal(node)) watch(node);
			for (const node of removed) if (isPortal(node)) unwatch(node);
			if (still()) return;
			const news = added.filter(isOwn).filter((node) => node.isConnected);
			const olds = removed.filter(isOwn).filter((node) => !node.isConnected);
			const [coming, going] = [overIn(news, COMING), overIn(olds, GOING)];
			// One in another's place is the same one, drawn again.
			if (coming !== undefined && going !== undefined && coming.className === going.className) return;
			if (coming !== undefined) come(news, coming);
			if (going !== undefined) go(olds, going, read.get(going) ?? 0);
		};
		const watch = (holder: Element) => {
			if (holders.has(holder)) return;
			const observer = new MutationObserver(heard);
			observer.observe(holder, { childList: true });
			holders.set(holder, observer);
			const held = [...holder.children];
			for (const inner of held) if (isPortal(inner)) watch(inner);
			// Put in with what it holds, which nobody tells of any more.
			if (holder === document.body || still()) return;
			const news = held.filter(isOwn);
			const coming = overIn(news, COMING);
			if (coming !== undefined) come(news, coming);
		};
		const unwatch = (holder: Node) => {
			const observer = holders.get(holder);
			holders.delete(holder);
			// Emptied and taken off in one go: what it held is told now, or never.
			const last = observer?.takeRecords() ?? [];
			observer?.disconnect();
			if (last.length > 0) heard(last);
		};
		watch(document.body);
		document.addEventListener("scroll", scrolled, { capture: true, passive: true });
		return () => {
			for (const observer of holders.values()) observer.disconnect();
			document.removeEventListener("scroll", scrolled, { capture: true });
		};
	}, []);
	return null;
}
