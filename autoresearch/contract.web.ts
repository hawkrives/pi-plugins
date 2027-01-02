// The name by which a session's area opens the experiments.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import { autoresearchPlugin } from "./plugin.ts";

/** Beside a session: an experiment by its id. Without one, the last. */
export const AutoresearchPane = plugin(autoresearchPlugin.name).sidePart<string | undefined>("pane");
