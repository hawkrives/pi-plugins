// What the pane's parts read through.

import type { PlainAccess } from "@earendil-works/pi-roam/v1/web";
import type { PullReader } from "./contract.ts";

export type Reader = PlainAccess<typeof PullReader>;
