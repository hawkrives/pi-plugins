// The lists the page reads, and what a person sets.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { LineShown } from "./line-shown.ts";
import { AwakeSessions, MadeThings, RecentSessions } from "./sessions.ts";

export default defineFacet((host, self) => {
	serveSelections(host, [RecentSessions, AwakeSessions, MadeThings]);
	self.contribute(Preferences, [LineShown]);
});
