// The switches of the agents' tools, kept per thing.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { AutoresearchToolsKind, SWITCHES } from "./contract.ts";
import { autoresearchPlugin } from "./plugin.ts";

const Switches = autoresearchPlugin.thingValue(AutoresearchToolsKind, "switches", switchesValue(SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, AutoresearchToolsKind, SWITCHES, Switches);
});
