// A small sign after a session's name in the sidebar, from whoever knows how its work stands. Other plugins have a copy of this
// (README, "For other plugins"); while this one is off, nobody reads what they give.
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, ReactNode } from "react";

/** What is said of a session: a sign, and in a few words what it means. */
export type Sign = { readonly Icon: ComponentType; readonly says: string };
export type SessionSignProps = {
	/** The session's workspace. */
	readonly session: string;
	/** Draws it; `undefined` where there is nothing to say of this one. */
	readonly children: (sign: Sign | undefined) => ReactNode;
};

/** What the names of all of them begin with, among the components plugins offer each other. */
export const SESSION_SIGNS = "tung.studio.session-sign.";

/** `sign` as the web facet of plugin `whose` contributes it, to Pi's own `Components`. */
export const sessionSign = (whose: string, sign: ComponentType<SessionSignProps>): ReturnType<typeof componentOf> =>
	componentOf({ name: `${SESSION_SIGNS}${whose}` }, sign);
