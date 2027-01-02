// A copy of the component `AskAssistant` in packages/assistants/ask.ts, as a plugin's build takes nothing from a folder beside it: a
// button that asks the assistant about a quote. It is nothing without Assistants, and where there is nobody to ask.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";

export type AskProps = {
	/** Where what is asked about stands: in his own conversation there is nothing to ask him about it. */
	readonly session: SessionId | undefined;
	/**
	 * Draws the button. `ask` is called in the press itself: his popup opens with `quote`, Markdown that ends in a blank line, in
	 * his message box after all that is there. Nothing is sent.
	 */
	readonly children: (
		ask: (quote: string) => void,
		him: { readonly name: string; readonly face: ReactNode },
	) => ReactNode;
};

/** Draws nothing where there is nobody to ask. A plugin names it by a copy of this line; without Assistants it is nothing as well. */
export const AskAssistant = plugin("tung.assistants").component<AskProps>("ask");
