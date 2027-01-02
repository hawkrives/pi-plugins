// Terminals by their folder (`folder.ts`), where Pi lists them. The words stay Pi's, whole, for whoever reads the page
// otherwise; the short ones are drawn over them (`terminals.module.css`). Each says it is there by an animation that
// does nothing, so the page is not watched for them.
import { useEffect } from "react";
import { folderIn } from "./folder.ts";

const HERE = "studio-name-here";
const SHORT = "data-studio-short";

export function TerminalNames() {
	useEffect(() => {
		const watched = new Map<Element, MutationObserver>();
		const shorten = (label: Element) => {
			const short = folderIn(label.textContent.trim());
			if (short === undefined) label.removeAttribute(SHORT);
			else if (label.getAttribute(SHORT) !== short) label.setAttribute(SHORT, short);
		};
		const came = ({ animationName, target }: AnimationEvent) => {
			if (!animationName.endsWith(HERE) || !(target instanceof Element)) return;
			for (const [label, observer] of watched)
				if (!label.isConnected) {
					observer.disconnect();
					watched.delete(label);
				}
			shorten(target);
			if (watched.has(target)) return;
			const renamed = new MutationObserver(() => shorten(target));
			renamed.observe(target, { childList: true, characterData: true, subtree: true });
			watched.set(target, renamed);
		};
		document.addEventListener("animationstart", came);
		return () => {
			document.removeEventListener("animationstart", came);
			for (const [label, observer] of watched) {
				observer.disconnect();
				label.removeAttribute(SHORT);
			}
		};
	}, []);
	return null;
}
