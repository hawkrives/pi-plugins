// The rules over Pi's own composer. It is restyled, not replaced: replacing `Composer` would mean copying its drafts,
// uploads, suggestions and sending. These lean on Pi's `data-` attributes and on the field holding the text's scroller
// and the controls as two boxes; test/page.test.ts measures the result, so an update of Pi that moves them fails there.

/** On the root element while the plugin is loaded. */
export const ON = "data-one-line-composer";

/** On a field whose text doesn't fit between the buttons. */
export const GROWN = "data-one-line-grown";

/** On the root element while the person has the row under the box shown. */
export const ROW = "data-one-line-row";

const ROOT = `:root[${ON}]`;
const FIELD = `${ROOT} [data-composer-field]:has([data-message])`;
const PROMPT_PADDING = "var(--semantic-dimension-space-padding-small)";
/** A phone's keyboard can be up: the condition of Pi's own rule that hides the footer then. */
const TOUCH = "(pointer: coarse) and (not (any-pointer: fine))";
/** A session's composer with the row under it hidden: not asked for, no popup of it open, no model to choose. */
const RESTING = [
	`${ROOT}:not([${ROW}]) [data-composer]`,
	":not([data-coding-start-composer] [data-composer])",
	':not(:has([data-composer-footer] [aria-expanded="true"], [data-composer-state-action]))',
].join("");

export const CSS = `
${FIELD} {
	flex-direction: row;
	flex-wrap: nowrap;
	align-items: center;
	justify-content: flex-end;
	gap: var(--semantic-dimension-space-control-gap-small);
	padding: var(--semantic-dimension-space-padding-xx-small);
}

${FIELD} > div:has([data-message]) {
	flex: 1 1 0;
	min-inline-size: 0;
	margin-inline: 0;
}

/* The controls' own box goes, so Attach can stand before the text and the rest after it. */
${FIELD} > div:has([data-composer-send], [data-composer-stop]) {
	display: contents;
}

${FIELD}:not([${GROWN}]) > div > button {
	margin-inline: 0;
}

${FIELD} [data-message] {
	padding-inline: ${PROMPT_PADDING};
}

${FIELD} [data-message]::before {
	inset-inline: ${PROMPT_PADDING};
}

/* Wrapped text: the full width, the buttons in a row below. */
${FIELD}[${GROWN}] {
	flex-wrap: wrap;
}

${FIELD}[${GROWN}] > div:has([data-message]) {
	flex-basis: 100%;
}

${RESTING} [data-composer-footer] {
	display: none;
}

/* In a row: Attach, the text, the row's button, then the rest. Wrapped: the text first. */
${FIELD} [data-composer-attach] {
	order: -3;
}

${FIELD} > div:has([data-message]) {
	order: -2;
}

${FIELD}[${GROWN}] > div:has([data-message]) {
	order: -4;
}

${FIELD} [data-one-line-toggle] {
	order: -1;
}

/* Only where there is a row it can show. */
${ROOT} [data-coding-start-composer] [data-one-line-toggle],
${ROOT} [data-composer]:not(:has([data-composer-footer])) [data-one-line-toggle] {
	display: none;
}

@media ${TOUCH} {
	/* Pi hides the footer while a phone's keyboard is up; asked for, it shows. */
	${ROOT}[${ROW}] [data-composer] [data-composer-footer],
	${ROOT}[${ROW}] [data-composer] [data-composer-footer] > div:not(:empty) {
		display: flex !important;
	}

	/* While writing, no room for the home indicator under the composer: the keyboard covers it. Pi drops it once it
	 * sees the keyboard, which it didn't on an iPhone's home screen app. */
	${ROOT} [data-main-foot]:has([data-composer-field]:focus-within) {
		padding-block-end: 0;
	}
}
`;
