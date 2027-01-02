// A web address in what a person wrote is a link. Pi shows such a message as it was written, its addresses as words, while
// an answer's are links already. Found in the page as it changes: Pi offers no part for a message's words. The words stay
// as they were, for who copies or quotes them, and so does what is written as code.
import { useEffect } from "react";
import { addressesIn } from "./address-in.ts";
import styles from "./addresses-said.module.css";

/** A person's own words in a message: neither a quotation nor another agent's, which is Markdown. */
const SAID = "[data-transcript-user] p[class*='_rows_said']";

function link(said: Element): void {
	if (!said.textContent?.includes("://")) return;
	const texts: { readonly node: Text; readonly from: number }[] = [];
	const walker = document.createTreeWalker(said, NodeFilter.SHOW_TEXT);
	let length = 0;
	for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
		texts.push({ node, from: length });
		length += node.data.length;
	}
	// From the last on, so those before keep their places.
	for (const { from, to } of addressesIn(said.textContent).toReversed()) {
		const text = texts.findLast((each) => each.from <= from);
		if (text === undefined || to > text.from + text.node.data.length) continue;
		if (text.node.parentElement?.closest("a, button, [data-mention-copy]")) continue;
		// The text React made stays, cut short, and stays the first: React finds it when the message goes or changes.
		const words = text.node.splitText(from - text.from);
		words.splitText(to - from);
		const anchor = document.createElement("a");
		anchor.className = styles.address ?? "";
		anchor.href = words.data;
		anchor.target = "_blank";
		anchor.rel = "noreferrer noopener";
		words.replaceWith(anchor);
		anchor.append(words);
	}
}

export function AddressesSaid() {
	useEffect(() => {
		const page = new MutationObserver((changes) => {
			const found = new Set<Element>();
			for (const { target, addedNodes } of changes) {
				const within = (target instanceof Element ? target : target.parentElement)?.closest(SAID);
				if (within) found.add(within);
				for (const node of addedNodes)
					if (node instanceof Element) for (const each of node.querySelectorAll(SAID)) found.add(each);
			}
			for (const each of found) link(each);
		});
		page.observe(document.body, { childList: true, characterData: true, subtree: true });
		for (const each of document.querySelectorAll(SAID)) link(each);
		return () => page.disconnect();
	}, []);
	return null;
}
