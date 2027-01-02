// The name by which a session's area opens the plan review.

import type { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { planReviewPlugin } from "./plugin.ts";

/** Beside a session: the plan to review. Without one, the one handed over last. */
export const PlanPane = plugin(planReviewPlugin.name).sidePart<DocumentId | undefined>("pane");
