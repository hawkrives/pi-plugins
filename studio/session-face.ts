// What Studio offers other plugins' pages: a session's creature.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { Mood } from "./creature.tsx";

export type SessionFaceProps = {
	/** The session's workspace. */
	readonly session: string;
	readonly mood: Mood;
	/** The creature's size in pixels, a multiple of 8; its tile is a little larger. 24 where left out, as at Home. */
	readonly size?: number;
};

/**
 * A session's creature, for a plugin that lists sessions: the same one as in the sidebar and at Home. A plugin names it by a
 * copy of this line and asks `useComponent` for it, so it has a mark of its own to draw while Studio is off.
 */
export const SessionFace = plugin("tung.studio").component<SessionFaceProps>("session-face");
