// The name by which a session's area opens MR watch's view.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import { mrWatchPlugin } from "./plugin.ts";

export const WatchedPane = plugin(mrWatchPlugin.name).sidePart<undefined>("pane");
