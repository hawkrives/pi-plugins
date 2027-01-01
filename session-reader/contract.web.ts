// The name by which a session's area opens what the session may read.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import { sessionReaderPlugin } from "./plugin.ts";

export const ReadsPane = plugin(sessionReaderPlugin.name).sidePart<undefined>("pane");
