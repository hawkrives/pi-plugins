// A face of its own for a session a plugin keeps for one thing: in place of its creature wherever that stands, and over
// what its agent writes into other sessions, which is then seen as a person's message is. Other plugins have a copy of
// this (README, "For other plugins"); while this one is off, nobody reads what they give.
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, ReactNode } from "react";

export type OwnFaceProps = {
	/** Whose face is asked for: a session's, or a sender's by the name it signs with. */
	readonly session?: string;
	readonly sender?: string;
	readonly mood: "asleep" | "working" | "wants" | "failed";
	/** In pixels. */
	readonly size: number;
	/** Draws what is there, given the face; `undefined` where it is not this one's. */
	readonly children: (face: ReactNode | undefined) => ReactNode;
};

/** What the names of all of them begin with, among the components plugins offer each other. */
export const OWN_FACES = "tung.studio.own-face.";

/** `face` as the web facet of plugin `whose` contributes it, to Pi's own `Components`, as `homeRows` is. */
export const ownFace = (whose: string, face: ComponentType<OwnFaceProps>): ReturnType<typeof componentOf> =>
	componentOf({ name: `${OWN_FACES}${whose}` }, face);
