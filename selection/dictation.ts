// A copy of the component `BeginDictation` in packages/dictation/begin.ts, as a plugin's build takes nothing from a folder
// beside it: a button that begins a dictation with a quote. It is nothing without Dictation, and where nobody can dictate.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";

export type BeginProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly children: (begin: (quote: string) => void) => ReactNode;
};
export const BeginDictation = plugin("tung.dictation").component<BeginProps>("begin");
