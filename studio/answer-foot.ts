// What stands under an answer (Copy, Quote, the time) is Pi's, and comes when it is asked for (`answer-foot.module.css`):
// under the pointer, with the keyboard, or by a finger's press on the answer, which a second one takes back.
import { useEffect } from "react";
import "./answer-foot.module.css";

/** What in an answer has a press of its own. */
const PRESSED = "a, button, input, textarea, select, label, summary, img, [role], [tabindex]";

function ask(event: MouseEvent): void {
	// By the screen, as the styles go, not by the event's `pointerType`: not every phone says "touch" of a click.
	if (matchMedia("(hover: hover)").matches || !(event.target instanceof Element)) return;
	const answer = event.target.closest<HTMLElement>('[data-transcript-answer="final"]');
	const own = event.target.closest(PRESSED);
	if (answer === null || (own !== null && answer !== own && answer.contains(own))) return;
	if (getSelection()?.isCollapsed === false) return;
	answer.closest("[data-row-key]")?.toggleAttribute("data-studio-asked");
}

export function AnswerFootAsked() {
	useEffect(() => {
		document.addEventListener("click", ask);
		return () => document.removeEventListener("click", ask);
	}, []);
	return null;
}
