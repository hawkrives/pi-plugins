// The two lists of sessions everything here reads: the latest, and the ones awake (working, failed, or with an answer
// the person hasn't seen); and for Home what people and agents made with Pi's own kinds, the latest first. What a session's row says is what Pi's own sidebar says, by the same rule (`markOf`).
import { anyOf, attention, unread } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ReadAt, SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { studioPlugin } from "./plugin.ts";

const LATEST = [{ by: "touchedAt", dir: "desc" }] as const;

export const RecentSessions = studioPlugin.selection("recent", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [...LATEST],
});

export const AwakeSessions = studioPlugin.selection("awake", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(attention("working", "failed", "needs-you"), unread(ReadAt, SessionSummary.field("answeredAt"))),
	sort: [...LATEST],
});

/** Those made in a session too. */
export const MadeThings = studioPlugin.selection("made", {
	kinds: [DocumentKind, BoardKind, WidgetKind],
	depth: "everything",
	sort: [...LATEST],
});
