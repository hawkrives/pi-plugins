// The name by which a session's area opens the plan review.

import type { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type PlainAccess, plugin } from "@earendil-works/pi-roam/v1/web";
import type { PlanReview } from "./contract.ts";
import { planReviewPlugin } from "./plugin.ts";

/** A session's review, as the page holds it. */
export type HeldReview = PlainAccess<typeof PlanReview>;

/** Beside a session: the plan to review. Without one, the one handed over last. */
export const PlanPane = plugin(planReviewPlugin.name).sidePart<DocumentId | undefined>("pane");
