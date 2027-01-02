// Puts a hue on the page: the backgrounds of Pi and its plugins, each mixed with a little of it.

/** On the root element while the page is tinted. */
const ON = "data-folder-tint";

/** What `tint` sets on the root: the mixed colour, the ground's first and last, and the grounds' gradient. */
const MIX = "--folder-tint-mix";
const FIRST = "--folder-tint-first";
const LAST = "--folder-tint-last";
const GRADIENT = "--folder-tint-gradient";

/** How much of the mixed colour each background takes. Studio's own are here too; without Studio they have no value. */
const AMOUNTS = {
	"--semantic-color-background-canvas": 7,
	"--semantic-color-background-surface": 13,
	"--semantic-color-background-fill-secondary": 13,
	"--semantic-color-background-fill-secondary-hover": 15,
	"--semantic-color-background-fill-secondary-active": 17,
	"--studio-pane": 7,
	"--studio-raised": 7,
};

/** How much of the folders' own colours the ground takes: what is around the panes. */
const GROUND_AMOUNT = 18;
const GROUND = "--folder-tint-ground";

const colour = (hue: number) => `light-dark(oklch(0.7 0.2 ${hue}), oklch(0.5 0.18 ${hue}))`;
const mixed = (background: string, tint: string, amount: number) =>
	`color-mix(in oklab, ${background}, ${tint} ${amount}%)`;
const ground = (tint: string) => mixed(`var(${GROUND})`, tint, GROUND_AMOUNT);
const kept = (token: string) => token.replace(/^--/, "--folder-tint-of-");
const tokens = Object.entries(AMOUNTS);

/**
 * A custom property can't be mixed from its own value on one element. So the root keeps each background's value under
 * another name, and the body, inside it, mixes from that. Whatever sets the root's colours (light or dark, Studio, a
 * theme) is followed by itself.
 *
 * The ground runs through the folders' colours from the window's top to its bottom, fixed to the
 * window so that its parts meet. What needs one colour of it takes the end it is at: a phone's own bar the first (it
 * reads the root's `background-color`), what fades at the foot of the sidebar the last.
 */
const CSS = `
:root[${ON}] {
	${GROUND}: var(--studio-ground, var(--semantic-color-background-canvas));
	${tokens.map(([token]) => `${kept(token)}: var(${token});`).join("\n\t")}
}

:root[${ON}] body {
	${tokens.map(([token, amount]) => `${token}: ${mixed(`var(${kept(token)})`, `var(${MIX})`, amount)};`).join("\n\t")}
	--studio-ground: ${ground(`var(${FIRST})`)};
}

:root:root:root:root[${ON}],
:root:root:root[${ON}] :is(body, [data-frame], [data-coding-sidebar]:not([data-collapsed]), [data-coding-drawer-kept]) {
	background: var(${GRADIENT}) fixed ${ground(`var(${FIRST})`)};
}

/* Pi's own panes show what is under them; a look that colours them, such as Studio, keeps its colour. */
:where(:root[${ON}] [data-pane-body]) {
	background: var(--semantic-color-background-canvas);
}

@media (width < 48rem) {
	:where(:root[${ON}] [data-frame] > main) {
		background: var(--semantic-color-background-canvas);
	}
}

:root[${ON}] body [data-coding-sidebar] {
	--studio-ground: ${ground(`var(${LAST})`)};
}
`;

/** Adds the rules, which do nothing until `tint`; returns what takes them and the tint away. */
export function tintRules(): () => void {
	// A constructed sheet: the page's CSP refuses a `<style>` element.
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(CSS);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	return () => {
		tint(undefined, []);
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
	};
}

/** Tints the page in `mix`, the ground in `each` from top to bottom; with no hue, puts its own colours back. */
export function tint(mix: number | undefined, each: readonly number[]): void {
	const { documentElement: root } = document;
	const [first, last] = [each[0], each.at(-1)];
	const on = mix !== undefined && first !== undefined && last !== undefined;
	if (!on && !root.hasAttribute(ON)) return;
	root.toggleAttribute(ON, on);
	const stops = each.map((hue) => ground(colour(hue)));
	// A gradient takes two stops or more.
	if (stops.length === 1) stops.push(...stops);
	const gradient = `linear-gradient(in oklab to bottom, ${stops.join(", ")})`;
	const values = on
		? { [MIX]: colour(mix), [FIRST]: colour(first), [LAST]: colour(last), [GRADIENT]: gradient }
		: { [MIX]: "", [FIRST]: "", [LAST]: "", [GRADIENT]: "" };
	// An empty value removes the property.
	for (const [name, value] of Object.entries(values)) root.style.setProperty(name, value);
	recolour(root);
}

/**
 * Terminals and Studio's phone bar hold colours they read once, and read them again when the scheme's attribute is
 * written, also when it stays as it was.
 */
function recolour(root: HTMLElement): void {
	const scheme = root.getAttribute("data-color-scheme");
	root.setAttribute("data-color-scheme", scheme ?? "");
	if (scheme === null) root.removeAttribute("data-color-scheme");
}
