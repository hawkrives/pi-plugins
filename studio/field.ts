// The field a session is begun in goes on as the session's own: sent, it goes from the middle of the page to the foot
// of the conversation, where Pi draws the next one only once the conversation is there. Until then a copy stands for
// it, so there is always a field. The real one takes every press and word from the moment it is there, also while it is
// still unseen under the copy, and is shown as soon as it is used. Going to a session that is
// there already moves its creature alone (`flight.tsx`): one thing moves, the one that was used.
import { messages as piMessages } from "@earendil-works/pi-roam/v1/transcript";
import { type Command, useKeyMatch } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { isWorkspacePath } from "./addresses.ts";
import styles from "./flight.module.css";
import { EASE, movesAlone } from "./flight.tsx";

const FIELD = '[class*="composer-module_inputGroup"]';
const START = "[data-coding-start-composer]";

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/** It is seen where it was before it leaves. */
const HOLD_MS = 32;
const FLY_MS = 480;
/** A send takes this long at most, and a conversation this long to come. */
const SENT_MS = 15_000;
const WAIT_MS = 8_000;
/** From a field's foot to its pane's: the line under it and the room round that (`places.module.css`), as a phone's
 * own edge asks for. */
const UNDER = 42;
const EDGE = "max(2px, var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))";

const boxOf = (element: Element): Box => {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left, top, width, height };
};
const isThere = (element: HTMLElement) => element.isConnected && element.getBoundingClientRect().height > 0;
const seen = (element: Element | null | undefined): element is HTMLElement =>
	element instanceof HTMLElement && isThere(element);
const isEmpty = (field: Element) => field.closest("[data-composer]")?.hasAttribute("data-empty") === true;
const inConversation = () => [...document.querySelectorAll(`[data-main-foot] ${FIELD}`)].find(seen);

// Pi's keys that send from a start, by their names (`composer-keys.ts` of its transcript): a person may have others.
const Send: Command = { id: "pi.transcript.send", title: piMessages.message("send") };
const Queue: Command = { id: "pi.transcript.queue", title: piMessages.message("send") };

/** Watches the starts for what is sent from them. */
export function FieldGoesOn() {
	const isSend = useKeyMatch(Send);
	const isQueue = useKeyMatch(Queue);
	const sends = useEffectEvent((event: KeyboardEvent) => {
		if (event.isComposing) return false;
		// Under a finger Send's key is a new line.
		return isQueue(event) || (!matchMedia("(pointer: coarse)").matches && isSend(event));
	});
	useEffect(() => {
		let stop = () => {};
		const sent = (field: HTMLElement) => {
			stop();
			stop = follow(field);
		};
		const pressed = (event: Event) => {
			if (!(event.target instanceof Element)) return;
			const field = event.target.closest(START)?.querySelector<HTMLElement>(FIELD);
			if (!seen(field) || isEmpty(field)) return;
			if (event instanceof KeyboardEvent) sends(event) && sent(field);
			else if (event.target.closest("[data-composer-send]") !== null) sent(field);
		};
		document.addEventListener("keydown", pressed, true);
		document.addEventListener("click", pressed, true);
		return () => {
			stop();
			document.removeEventListener("keydown", pressed, true);
			document.removeEventListener("click", pressed, true);
		};
	}, []);
	return null;
}

/** Waits for a field, sent, to leave the page, and goes on with it if a conversation took its place. */
function follow(sent: HTMLElement): () => void {
	const from = performance.now();
	const { backgroundColor, boxShadow, borderColor } = getComputedStyle(sent);
	let field = sent;
	let box = boxOf(field);
	// A send empties it, a moment before it goes or as it does: told of, not looked for, as no frame may fall between.
	let emptied = false;
	const empties = new MutationObserver(() => {
		if (emptied || !isEmpty(field)) return;
		emptied = true;
		// Home may list the session for a moment before it leaves: its creature has nowhere to come from.
		movesAlone(true);
	});
	const watch = (each: HTMLElement) => {
		const composer = each.closest("[data-composer]");
		if (composer !== null) empties.observe(composer, { attributes: true, attributeFilter: ["data-empty"] });
	};
	watch(field);
	const done = () => {
		empties.disconnect();
		movesAlone(false);
	};
	let frame = requestAnimationFrame(function look() {
		if (performance.now() - from > SENT_MS) return done();
		// A start may be drawn anew while its message is out.
		const again = isThere(field) ? field : document.querySelector(`${START} ${FIELD}`);
		if (seen(again)) {
			if (again !== field) watch(again);
			field = again;
			box = boxOf(field);
			frame = requestAnimationFrame(look);
			return;
		}
		// Left for another page before it was sent, or with less motion asked for: it is simply gone.
		empties.disconnect();
		if (!(emptied || isEmpty(field)) || !toConversation()) return done();
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
		const copy = field.cloneNode(true) as HTMLElement;
		Object.assign(copy.style, { backgroundColor, boxShadow, borderColor });
		stop = goOn(copy, box);
	});
	let stop = () => {
		cancelAnimationFrame(frame);
		done();
	};
	return () => stop();
}

const toConversation = () =>
	isWorkspacePath(location.pathname) && document.querySelector("[data-studio-home]") === null;

function goOn(copy: HTMLElement, from: Box): () => void {
	for (const element of [copy, ...copy.querySelectorAll("*")]) {
		element.removeAttribute("id");
		element.removeAttribute("contenteditable");
	}
	copy.classList.add(styles.away ?? "", styles.field ?? "");
	copy.setAttribute("aria-hidden", "true");
	copy.setAttribute("data-studio-field", "");
	Object.assign(copy.style, { inlineSize: `${from.width}px`, blockSize: `${from.height}px` });
	copy.style.transform = `translate(${from.left}px, ${from.top}px)`;
	document.body.append(copy);
	const start = performance.now();
	/** Pressed before there was a real one. */
	let pressed = false;
	/** A press meant for the copy where the real one isn't yet: from going down until it is a click. */
	let caught = false;
	const use = (event: Event) => {
		const at = event.target;
		if (!(at instanceof Node)) return;
		if (real?.contains(at)) {
			// The browser gives it what was pressed there: Send, or a place in the words.
			end();
			return;
		}
		if (event.type === "pointerdown" && event instanceof PointerEvent)
			caught = isOnWay(from, copy.getBoundingClientRect(), event);
		if (event.type === "pointercancel") caught = false;
		if (!caught || event.type === "input") return;
		// What lies under the copy isn't what was meant, and the focus stays where it is.
		event.preventDefault();
		event.stopPropagation();
		if (event.type !== "click") return;
		caught = false;
		if (real === undefined) pressed = true;
		else {
			focus(real);
			end();
		}
	};
	const used = new AbortController();
	for (const type of ["pointerdown", "pointercancel", "mousedown", "click", "input"])
		document.addEventListener(type, use, { capture: true, signal: used.signal });

	let now = from;
	let goal: Box | undefined;
	let moving: Animation | undefined;
	let real: HTMLElement | undefined;
	const go = (to: Box) => {
		const first = moving === undefined;
		moving = copy.animate([sized(now, to), sized(to, now)], {
			delay: first ? HOLD_MS : 0,
			duration: first ? FLY_MS : 200,
			easing: EASE,
			fill: "both",
		});
		moving.onfinish = () => {
			now = to;
		};
		goal = to;
	};
	const sized = (box: Box, to: Box): Keyframe => ({
		transform: `translate(${box.left}px, ${box.top}px)`,
		// The same size at both ends, as it mostly is, it moves without being laid out again.
		...(alike(box, to) ? {} : { inlineSize: `${box.width}px`, blockSize: `${box.height}px` }),
	});
	const end = () => {
		cancelAnimationFrame(frame);
		used.abort();
		movesAlone(false);
		copy.remove();
		real?.removeAttribute("data-studio-away");
	};
	const meet = () => {
		const next = inConversation();
		if (next === real) return;
		real?.removeAttribute("data-studio-away");
		next?.setAttribute("data-studio-away", "");
		real = next;
		// Only looked at from here on: what is pressed or written is the real one's.
		copy.style.pointerEvents = real === undefined ? "" : "none";
		if (pressed && real !== undefined) focus(real);
		pressed = pressed && real === undefined;
	};
	meet();
	let frame = requestAnimationFrame(function look() {
		// Gone on to another page, there is nothing to stand for.
		if (!toConversation()) return end();
		if (performance.now() - start > WAIT_MS) return end();
		meet();
		const to = real === undefined ? expected(from) : restOf(real);
		const arrived = moving?.playState === "finished";
		if (to !== undefined && (goal === undefined || !near(to, goal))) {
			// Pi's stands elsewhere than was thought: on its way it turns there, come it takes the last of it.
			if (moving !== undefined && !arrived) {
				(moving.effect as KeyframeEffect).setKeyframes([sized(from, to), sized(to, now)]);
				goal = to;
			} else go(to);
		} else if (real !== undefined && arrived && !caught && isSolid(real)) return end();
		frame = requestAnimationFrame(look);
	});
	return end;
}

const focus = (field: HTMLElement) =>
	field.querySelector<HTMLElement>("[contenteditable='true'], textarea")?.focus({ preventScroll: true });
/** Whether a press is on the way from `from` to `now`: who aims at what moves presses where it was a moment ago. */
const isOnWay = (from: Box, now: Box, { clientX: x, clientY: y }: PointerEvent) =>
	x >= Math.min(from.left, now.left) &&
	x <= Math.max(from.left + from.width, now.left + now.width) &&
	y >= Math.min(from.top, now.top) &&
	y <= Math.max(from.top + from.height, now.top + now.height);
const near = (a: Box, b: Box) => Math.abs(a.left - b.left) + Math.abs(a.top - b.top) < 1 && alike(a, b);
const alike = (a: Box, b: Box) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

/** Where the conversation's field will stand: at its pane's foot, in the middle. */
function expected(from: Box): Box | undefined {
	const main = document.querySelector("[data-coding-app] > main");
	if (main === null) return undefined;
	const { left, right, bottom } = main.getBoundingClientRect();
	const wide = innerWidth >= 768;
	// A desktop's pane has the gap round it, and its hairline.
	const pane = wide ? { left, right: right - 8, bottom: bottom - 9 } : { left, right, bottom };
	const room = pane.right - pane.left;
	const width = Math.min(from.width, room - 2 * (!wide ? 12 : room > 672 ? 15 : 23));
	return {
		left: (pane.left + pane.right - width) / 2,
		top: pane.bottom - UNDER - edge() - from.height,
		width,
		height: from.height,
	};
}

/** What a phone's own edge takes of the page's foot. */
function edge(): number {
	const probe = document.createElement("div");
	Object.assign(probe.style, { position: "fixed", visibility: "hidden", paddingBlockEnd: EDGE });
	// In the page: a phone's dock keeps it clear of that edge.
	(document.querySelector("[data-frame] > main") ?? document.body).append(probe);
	const taken = Number.parseFloat(getComputedStyle(probe).paddingBlockEnd);
	probe.remove();
	return taken;
}

/** Where `element` comes to rest: what is around it may still be arriving. */
function restOf(element: HTMLElement): Box {
	const box = boxOf(element);
	let moved = 0;
	for (let around = element.parentElement; around !== null; around = around.parentElement) {
		const { translate } = getComputedStyle(around);
		if (translate !== "none") moved += Number.parseFloat(translate.split(" ")[1] ?? "0");
	}
	return { ...box, top: box.top - moved };
}

function isSolid(element: HTMLElement): boolean {
	for (let around = element.parentElement; around !== null; around = around.parentElement)
		if (Number(getComputedStyle(around).opacity) < 0.99) return false;
	return true;
}
