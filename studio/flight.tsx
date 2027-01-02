// A session's creature is one creature: going from Home to its session and back, it moves, with its name, from the
// place it stood in to the place it stands in now. The page has changed by then, so nothing waits for it; what moves is
// a copy over the page, by transforms alone, which the browser runs beside whatever the page is busy with.
import { usePageView } from "@earendil-works/pi-roam/v1/web";
import { Component, type RefObject, useLayoutEffect } from "react";
import styles from "./flight.module.css";

/** Where a creature stands for its session: its row at Home, the title bar, or as the one that needs the person. */
export type Stand = "card" | "title" | "needs";

/** From where it comes to each. */
const FROM: Readonly<Record<Stand, readonly Stand[]>> = { title: ["card", "needs"], card: ["title"], needs: [] };

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
type Name = { readonly box: Box; readonly size: number; readonly text: string };
type Left = {
	/** Where it stood; one on its way counts as in both. */
	readonly stands: readonly Stand[];
	readonly tile: Box;
	readonly name: Name | undefined;
	readonly at: number;
};
type Flying = {
	readonly from: Left;
	/** The creature it will be. */
	readonly to: HTMLElement;
	/** The copy seen on its way. */
	readonly tile: HTMLElement;
	readonly name: HTMLElement | undefined;
	end(): void;
};

/** Every creature that stands for its session now, where each stood on the page before, and those on their way. */
const standing = new Map<HTMLElement, { readonly id: string; readonly stand: Stand }>();
const left = new Map<string, Left>();
const away = new Map<string, Flying>();

/** A page slower than this has nothing to do with the one before it. */
const SOON_MS = 2_000;
const FLY_MS = 260;
export const EASE = "cubic-bezier(0.35, 0, 0.1, 1)";

/** Whether the field moves (`field.ts`): then nothing else does. */
let byField = false;

export function movesAlone(field: boolean): void {
	byField = field;
}

/** Keeps the creature drawn in `ref` one with the same creature on the page before. */
export function useStand(ref: RefObject<HTMLElement | null>, id: string, stand: Stand | undefined): void {
	useLayoutEffect(() => {
		const tile = ref.current;
		if (tile === null || stand === undefined) return;
		standing.set(tile, { id, stand });
		const from = left.get(id);
		if (from?.stands.some((each) => FROM[stand].includes(each))) {
			left.delete(id);
			if (performance.now() - from.at < SOON_MS && !byField) fly(id, from, tile, stand);
		}
		return () => {
			standing.delete(tile);
			// Drawn anew while it is on its way: it goes on from there.
			const flying = away.get(id);
			if (flying?.to !== tile) return;
			left.set(id, leaving(tile, stand, flying));
			flying.end();
		};
	}, [ref, id, stand]);
}

/** The page last seen by any of those below. */
let shown: string | undefined;

/** The page, as `BeforePage` tells one from another. */
export function usePageKey(): string {
	const page = usePageView();
	const path = page.kind === "app" || page.kind === "target" ? page.path.map((step) => step.workspace).join() : "";
	return `${page.kind === "app" ? page.app.id : page.kind} ${path}`;
}

/**
 * Takes down where every creature stands right before the page becomes another: a moment later it is laid out anew.
 * Whatever changes with the page draws one of its own, as the first of them to change does it for all.
 */
export class BeforePage extends Component<{ readonly page: string }> {
	override getSnapshotBeforeUpdate(before: { readonly page: string }): null {
		if (before.page === this.props.page || shown === this.props.page) return null;
		shown = this.props.page;
		left.clear();
		for (const [tile, { id, stand }] of standing) {
			const flying = away.get(id);
			if (flying !== undefined && flying.to !== tile) continue;
			const now = leaving(tile, stand, flying);
			if (onScreen(now.tile)) left.set(id, now);
		}
		return null;
	}

	override componentDidUpdate() {}

	override render() {
		return null;
	}
}

function leaving(tile: HTMLElement, stand: Stand, flying: Flying | undefined): Left {
	const name = flying === undefined ? nameBy(tile, stand) : flying.name;
	return {
		stands: flying === undefined ? [stand] : [stand, ...flying.from.stands],
		tile: (flying?.tile ?? tile).getBoundingClientRect(),
		name: name === undefined ? flying?.from.name : nameIn(name),
		at: performance.now(),
	};
}

function nameBy(tile: HTMLElement, stand: Stand): HTMLElement | undefined {
	const near = stand === "title" ? document.querySelector("[data-studio-title]") : tile.parentElement;
	return near?.querySelector<HTMLElement>("[data-studio-name]") ?? undefined;
}

function nameIn(element: HTMLElement): Name {
	const box = element.getBoundingClientRect();
	const drawn = element.offsetHeight === 0 ? 1 : box.height / element.offsetHeight;
	return { box, size: Number.parseFloat(getComputedStyle(element).fontSize) * drawn, text: element.textContent };
}

const onScreen = (box: Box) =>
	box.width > 0 &&
	box.top + box.height > 0 &&
	box.top < innerHeight &&
	box.left + box.width > 0 &&
	box.left < innerWidth;

/** Where `element` comes to rest: Home's list rises a little as it shows. */
function restOf(element: HTMLElement): Box {
	const { left, top, width, height } = element.getBoundingClientRect();
	const rising = element.closest("[data-studio-rises]");
	const by = rising === null ? 0 : Number.parseFloat(getComputedStyle(rising).translate.split(" ")[1] ?? "0");
	return { left, top: top - (Number.isNaN(by) ? 0 : by), width, height };
}

const at = (x: number, y: number, scale: number) => ({ transform: `translate(${x}px, ${y}px) scale(${scale})` });

function fly(id: string, from: Left, tile: HTMLElement, stand: Stand): void {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	// Hidden before the page is first drawn, measured once all of it is in its place.
	tile.setAttribute("data-studio-away", "");
	let name: HTMLElement | undefined;
	let landed = () => {};
	let frame = requestAnimationFrame(function leave() {
		const to = restOf(tile);
		// Its place may come a moment after it.
		if (to.width === 0 || getComputedStyle(tile).visibility === "hidden") {
			frame = requestAnimationFrame(leave);
			return;
		}
		// Down the list it is simply there.
		if (!onScreen(to)) {
			end();
			return;
		}
		name = nameBy(tile, stand);
		// All is measured before anything is put on the page, which would have it laid out anew.
		const named = name === undefined || from.name === undefined ? undefined : nameLook(name);
		// Drawn at the larger of its two sizes, so it is sharp all the way.
		const wide = Math.max(from.tile.width, to.width);
		const creature = tile.cloneNode(true) as HTMLElement;
		creature.removeAttribute("data-studio-away");
		creature.classList.add(styles.away ?? "");
		const size = Number.parseFloat(tile.style.getPropertyValue("--size"));
		creature.style.setProperty("--size", `${(size * wide) / to.width}px`);
		document.body.append(creature);
		const words =
			name === undefined || from.name === undefined || named === undefined
				? undefined
				: wordsOf(name, from.name, named);
		name?.toggleAttribute("data-studio-away", words !== undefined);

		const options = { duration: FLY_MS, easing: EASE, fill: "both" } as const;
		const start = at(from.tile.left, from.tile.top, from.tile.width / wide);
		const moving = creature.animate([start, at(to.left, to.top, to.width / wide)], options);
		const speaking = words?.element.animate([words.start, words.first], options);
		moving.onfinish = end;
		away.set(id, { from, to: tile, tile: creature, name: words?.element, end });

		// What it goes to may still move, as the rest of the page comes in.
		let last = to;
		const follow = () => {
			frame = requestAnimationFrame(follow);
			const now = restOf(tile);
			if (Math.abs(now.left - last.left) + Math.abs(now.top - last.top) < 0.5) return;
			last = now;
			(moving.effect as KeyframeEffect).setKeyframes([start, at(now.left, now.top, now.width / wide)]);
			if (words !== undefined) (speaking?.effect as KeyframeEffect).setKeyframes([words.start, words.end()]);
		};
		frame = requestAnimationFrame(follow);
		landed = () => {
			creature.remove();
			words?.element.remove();
		};
	});
	// A page never drawn (a hidden tab) ends no animation.
	const late = setTimeout(end, 1_500);
	function end() {
		cancelAnimationFrame(frame);
		clearTimeout(late);
		away.delete(id);
		tile.removeAttribute("data-studio-away");
		name?.removeAttribute("data-studio-away");
		landed();
	}
	away.set(id, { from, to: tile, tile, name: undefined, end });
}

const nameLook = (name: HTMLElement) => {
	const { fontFamily, fontWeight, letterSpacing, color } = getComputedStyle(name);
	return { to: nameIn(name), rest: restOf(name), font: { fontFamily, fontWeight, letterSpacing, color } };
};

/** As high as its line (`flight.module.css`). */
const LINE = 1.5;

/** The name on its way from `from` to `name`, which may not have its words yet. */
function wordsOf(name: HTMLElement, from: Name, { to, rest, font }: ReturnType<typeof nameLook>) {
	const element = document.createElement("span");
	const size = Math.max(from.size, to.size);
	element.className = `${styles.away} ${styles.name}`;
	element.setAttribute("aria-hidden", "true");
	element.textContent = to.text === "" ? from.text : to.text;
	Object.assign(element.style, { ...font, fontSize: `${size}px` });
	const tall = size * LINE;
	const room = to.box.width > 0 ? (to.box.width * size) / to.size : (from.box.width * size) / from.size;
	element.style.maxInlineSize = `${Math.ceil(room) + 1}px`;
	document.body.append(element);
	const place = (box: Box, scale: number) => at(box.left, box.top + box.height / 2 - (tall * scale) / 2, scale);
	return {
		element,
		start: place(from.box, from.size / size),
		first: place(rest, to.size / size),
		end: () => place(restOf(name), to.size / size),
	};
}
