// A phone's own bar over the page in the ground's colour, so that the window is one piece up to its edge. Pi names its
// canvas there, by the theme or the device; the browser takes the first `theme-color` that applies, so ours goes first.
//
// iOS 26 reads no `theme-color` in an app on the home screen: it blurs the page under its bar, down past Pi's own bar,
// unless a fixed element across the top has a colour, which it then paints there instead. The strip below is that
// element: as wide as the page, over all, 11px high so WebKit takes its colour from CSS, and clipped to its text, of
// which it has none, so it paints nothing and takes no touch (https://github.com/rexdotsh/ios-pwa-top-blur).
import { useEffect } from "react";

const STRIP = [
	"position: fixed",
	"inset: 0 0 auto",
	"block-size: 11px",
	"z-index: 2147483647",
	"pointer-events: none",
	"background-color: var(--studio-ground)",
	"-webkit-background-clip: text",
	"background-clip: text",
].join(";");

export function BarColour() {
	useEffect(() => {
		const root = document.documentElement;
		const ours = document.createElement("meta");
		ours.name = "theme-color";
		const strip = document.createElement("div");
		strip.setAttribute("aria-hidden", "true");
		strip.style.cssText = STRIP;
		document.body.append(strip);
		const paint = () => {
			ours.content = getComputedStyle(root).backgroundColor;
			document.head.prepend(ours);
		};
		paint();
		// Pi says the chosen theme on the root and puts its own colour first meanwhile.
		const chosen = new MutationObserver(paint);
		chosen.observe(root, { attributeFilter: ["data-color-scheme"] });
		const device = matchMedia("(prefers-color-scheme: dark)");
		device.addEventListener("change", paint);
		return () => {
			chosen.disconnect();
			device.removeEventListener("change", paint);
			ours.remove();
			strip.remove();
		};
	}, []);
	return null;
}
