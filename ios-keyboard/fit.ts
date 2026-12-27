// Keeps Pi Roam's page inside what stays visible while an on-screen keyboard is up. iOS Safari ignores the page's
// `interactive-widget=resizes-content`: it lays the keyboard over a full-height page and pans it.

/** Less room lost than this is a browser's bars coming and going, not a keyboard. */
const KEYBOARD_MIN = 150;

/** Starts fitting; returns what stops it and puts the page back. */
export function fitToKeyboard(): () => void {
	const viewport = window.visualViewport;
	// Touch-only devices: the condition of Pi Roam's own keyboard-up rules.
	const touch = window.matchMedia("(pointer: coarse) and (not (any-pointer: fine))");
	if (!viewport) return () => {};

	const style = document.createElement("style");
	let width = 0;
	let tallest = 0;
	let applied = "";
	let frame = 0;

	const measure = () => {
		frame = 0;
		// A turn of the phone is a new width, and starts the tallest height again.
		const nowWidth = Math.round(viewport.width * viewport.scale);
		const height = viewport.height * viewport.scale;
		if (nowWidth !== width) {
			width = nowWidth;
			tallest = 0;
		}
		tallest = Math.max(tallest, height, window.innerHeight);
		const focused = document.activeElement;
		const editing =
			focused instanceof HTMLElement && (focused.isContentEditable || focused.matches("input, textarea"));
		// A pinch zoom shrinks the visual viewport too: leave the page alone then.
		const up = touch.matches && editing && viewport.scale < 1.05 && height < tallest - KEYBOARD_MIN;
		const top = Math.max(0, Math.round(viewport.pageTop));
		const size = Math.round(viewport.height);
		// `[data-area]` is the chrome's frame.
		const css = up
			? `#root{position:relative;top:${top}px;height:${size}px}#root [data-area]{block-size:${size}px}`
			: "";
		if (css !== applied) {
			const resized = !applied.includes(`height:${size}px`);
			applied = css;
			style.textContent = css;
			if (up && resized) focused?.scrollIntoView({ block: "nearest" });
		}
	};
	const schedule = () => {
		frame ||= requestAnimationFrame(measure);
	};

	document.head.append(style);
	viewport.addEventListener("resize", schedule);
	viewport.addEventListener("scroll", schedule);
	document.addEventListener("focusin", schedule);
	document.addEventListener("focusout", schedule);
	schedule();
	return () => {
		cancelAnimationFrame(frame);
		viewport.removeEventListener("resize", schedule);
		viewport.removeEventListener("scroll", schedule);
		document.removeEventListener("focusin", schedule);
		document.removeEventListener("focusout", schedule);
		style.remove();
	};
}
