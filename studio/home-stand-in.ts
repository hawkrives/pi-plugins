// There is one Home: Pi's own shows until there is a session to come back to (it sets a new Pi up), then ours. What other
// plugins have on Pi's (`HomeParts`, a tile) is an app of theirs, which is in the bar, and Pi's "Show me around" stands
// under the start composer, so nothing is out of reach.
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { homePath, redirect, usePageView, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { PI_HOME } from "./addresses.ts";
import { StudioHome, studioPlugin } from "./plugin.ts";
import { RecentSessions } from "./sessions.ts";

const FIRST = { workspace: PI_WORKSPACE, screen: studioPlugin.id("home") };

export function HomeStandIn() {
	const page = usePageView();
	const found = useSelection(RecentSessions, FIRST);
	const atPis = page.kind === "app" && page.app.id === PI_HOME && page.target === undefined;
	const some = found.kind === "ready" && found.rows.length > 0;
	useEffect(() => {
		if (atPis && some) redirect(homePath([], StudioHome));
	}, [atPis, some]);
	return null;
}
