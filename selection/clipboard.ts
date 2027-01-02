// What the menu copies. By the browser's own copy: it works also where Pi is open at an address without https, which has
// no `navigator.clipboard`.

import { copyMentionParts, type MentionParts } from "@earendil-works/pi-roam/v1/web/mentions";

/**
 * Copies `text`, `html` for what takes it, and `parts` (the text with its chips) for a message box of this Pi; whether it
 * did.
 */
export async function copy(
	text: string,
	{ html, parts }: { html?: string | undefined; parts?: MentionParts | undefined } = {},
): Promise<boolean> {
	let set = false;
	const onCopy = (event: ClipboardEvent) => {
		if (event.clipboardData === null) return;
		event.clipboardData.setData("text/plain", text);
		if (html !== undefined) event.clipboardData.setData("text/html", html);
		if (parts !== undefined) copyMentionParts(event.clipboardData, parts);
		event.preventDefault();
		event.stopImmediatePropagation();
		set = true;
	};
	window.addEventListener("copy", onCopy, true);
	try {
		if (document.execCommand("copy") && set) return true;
	} finally {
		window.removeEventListener("copy", onCopy, true);
	}
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
