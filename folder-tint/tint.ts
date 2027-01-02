// Puts a hue on the page: the backgrounds of Pi and its plugins, each mixed with a little of it.

/** On the root element while the page is tinted. */
const ON = "data-folder-tint";
const HUE = "--folder-tint-hue";

/** How much of the colour each background takes. Studio's own are here too; without Studio they have no value. */
const AMOUNTS = {
	"--semantic-color-background-canvas": 7,
	"--semantic-color-background-surface": 13,
	"--semantic-color-background-fill-secondary": 13,
	"--semantic-color-background-fill-secondary-hover": 15,
	"--semantic-color-background-fill-secondary-active": 17,
	"--studio-pane": 7,
	"--studio-raised": 7,
	"--studio-ground": 18,
};

const mixed = (background: string, amount: number) =>
	`color-mix(in oklab, ${background}, var(--folder-tint) ${amount}%)`;
const kept = (token: string) => token.replace(/^--/, "--folder-tint-of-");
const tokens = Object.entries(AMOUNTS);

/**
 * A custom property can't be mixed from its own value on one element. So the root keeps each background's value under
 * another name, and the body, inside it, mixes from that. Whatever sets the root's colours (light or dark, Studio, a
 * theme) is followed by itself. The root's own background shows past the page's ends, and in Studio's phone bar.
 */
const CSS = `
:root[${ON}] {
	--folder-tint: light-dark(oklch(0.7 0.2 var(${HUE})), oklch(0.5 0.18 var(${HUE})));
	${tokens.map(([token]) => `${kept(token)}: var(${token});`).join("\n\t")}
}

:root:root:root:root[${ON}] {
	background: ${mixed("var(--studio-ground, var(--semantic-color-background-canvas))", AMOUNTS["--studio-ground"])};
}

:root[${ON}] body {
	${tokens.map(([token, amount]) => `${token}: ${mixed(`var(${kept(token)})`, amount)};`).join("\n\t")}
}
`;

/** Adds the rules, which do nothing until `tint`; returns what takes them and the tint away. */
export function tintRules(): () => void {
	// A constructed sheet: the page's CSP refuses a `<style>` element.
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(CSS);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	return () => {
		tint(undefined);
		document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
	};
}

/** Tints the page in `hue`; with none, puts its own colours back. */
export function tint(hue: number | undefined): void {
	const { documentElement: root } = document;
	const value = hue === undefined ? "" : String(hue);
	if (root.style.getPropertyValue(HUE) === value) return;
	root.toggleAttribute(ON, hue !== undefined);
	if (hue === undefined) root.style.removeProperty(HUE);
	else root.style.setProperty(HUE, value);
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
