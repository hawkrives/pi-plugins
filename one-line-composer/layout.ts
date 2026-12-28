// Puts the rules on the page, tells each composer's field whether its text has wrapped, and keeps the focus in the text
// on a press in the row under it.

import { CSS, GROWN, ON, ROW } from "./style.ts";

const FIELD = "[data-composer-field]";

/** Who hears that the row was shown or hidden: each composer's button. */
const listeners = new Set<() => void>();

/** Whether the person has the row under the box shown, in every composer of the page. */
export const rowShown = (): boolean => document.documentElement.hasAttribute(ROW);

export function toggleRow(): void {
	document.documentElement.toggleAttribute(ROW);
	for (const heard of listeners) heard();
}

export function followRow(heard: () => void): () => void {
	listeners.add(heard);
	return () => listeners.delete(heard);
}

/** Starts; returns what stops it and puts the page back. */
export function oneLine(): () => void {
	// A constructed sheet: the page's CSP refuses a `<style>` element.
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(CSS);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	document.documentElement.setAttribute(ON, "");

	/** Each field followed, with the width it was last measured at. */
	const widths = new Map<HTMLElement, number>();
	let frame = 0;

	/** Whether the text wraps between the buttons: measured there, whatever the field shows now, within one task. */
	const measure = (field: HTMLElement) => {
		const prompt = field.querySelector<HTMLElement>("[data-message]");
		if (prompt === null) return;
		field.removeAttribute(GROWN);
		const style = getComputedStyle(prompt);
		const oneRow =
			Number.parseFloat(style.lineHeight) * 1.5 +
			Number.parseFloat(style.paddingTop) +
			Number.parseFloat(style.paddingBottom);
		field.toggleAttribute(GROWN, prompt.offsetHeight > oneRow);
		widths.set(field, field.offsetWidth);
	};

	// A new width wraps the text elsewhere. Measured a frame later: a measure changes the field's height, which the
	// observer may not do to what it observes.
	const resized = new ResizeObserver(() => {
		frame ||= requestAnimationFrame(() => {
			frame = 0;
			for (const [field, width] of widths) if (field.offsetWidth !== width) measure(field);
		});
	});

	const follow = (field: HTMLElement) => {
		if (!widths.has(field)) resized.observe(field);
		measure(field);
	};

	// Typing, a chip, a restored draft, a send that empties the field: all change what is in it. Before the next paint.
	const changed = new MutationObserver((records) => {
		const fields = new Set<HTMLElement>();
		for (const { target, addedNodes } of records) {
			const element = target instanceof Element ? target : target.parentElement;
			const field = element?.closest<HTMLElement>(FIELD);
			if (field) fields.add(field);
			for (const node of addedNodes) {
				if (!(node instanceof HTMLElement)) continue;
				if (node.matches(FIELD)) fields.add(node);
				for (const found of node.querySelectorAll<HTMLElement>(FIELD)) fields.add(found);
			}
		}
		for (const field of widths.keys()) {
			if (field.isConnected) continue;
			resized.unobserve(field);
			widths.delete(field);
		}
		for (const field of fields) follow(field);
	});
	changed.observe(document.body, { childList: true, characterData: true, subtree: true });
	for (const field of document.querySelectorAll<HTMLElement>(FIELD)) follow(field);

	// A press in the row under the box keeps the focus in the text: Safari focuses no button, so the keyboard would go
	// down and the page move under the press.
	const keepFocus = (event: MouseEvent) => {
		const button = (event.target as Element).closest("[data-composer-footer] button");
		const field = button?.closest("[data-composer]")?.querySelector(FIELD);
		if (field?.contains(document.activeElement)) event.preventDefault();
	};
	document.addEventListener("mousedown", keepFocus, true);

	return () => {
		cancelAnimationFrame(frame);
		changed.disconnect();
		resized.disconnect();
		document.removeEventListener("mousedown", keepFocus, true);
		for (const field of widths.keys()) field.removeAttribute(GROWN);
		document.documentElement.removeAttribute(ON);
		document.documentElement.removeAttribute(ROW);
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
	};
}
