// What can be done with a session a plugin keeps for one thing: that plugin says which acts of its menu fit, and the menu has
// those alone, wherever Studio shows it. Pi has no word for it. Other plugins have a copy of this (README, "For other
// plugins"); while this one is off, nobody reads what they give.
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";

/**
 * `acts`: the ids of the menu's items that fit it, Pi's (`pi.coding.settings`) and plugins'. `open`: where a press on it
 * in a list (Home's) goes instead of its page in Coding, such as an assistant's popup.
 */
export type OwnActs = { readonly session: string; readonly acts: readonly string[]; readonly open?: () => void };

/** Draws nothing, and tells the sessions of its plugin, at first and at each change. */
export type ActsSource = ComponentType<{ readonly onSessions: (sessions: readonly OwnActs[]) => void }>;

/** What the names of all of them begin with, among the components plugins offer each other. */
export const OWN_ACTS = "tung.studio.own-acts.";

/** `source` as the web facet of plugin `whose` contributes it, to Pi's own `Components`, as `homeRows` is. */
export const ownActs = (whose: string, source: ActsSource): ReturnType<typeof componentOf> =>
	componentOf({ name: `${OWN_ACTS}${whose}` }, source);
