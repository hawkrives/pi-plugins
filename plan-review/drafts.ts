// What a person is typing in a review and has not added or sent, per plan and device. The notes themselves are on the
// server.

import { int, nullable, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { TEXT_MAX, WORDS_MAX } from "./contract.ts";
import { planReviewPlugin } from "./plugin.ts";

/** A comment being written: on lines of a round, or a change of `note`. */
const Writing = obj({
	note: str(),
	round: int(),
	start: int(),
	end: int(),
	words: str({ max: WORDS_MAX }),
	/** What the lines say, to show once the plan has changed there. */
	quote: str({ max: WORDS_MAX }),
	text: str({ max: TEXT_MAX }),
});
export type Writing = Static<typeof Writing>;

const Draft = obj({
	writing: nullable(Writing),
	/** What is said of the whole plan. */
	whole: str({ max: TEXT_MAX }),
});
export type Draft = Static<typeof Draft>;

export const Drafts = plugin(planReviewPlugin.name).pageSlot<Draft>("drafts", {
	initial: { writing: null, whole: "" },
	stored: { version: 1, schema: Draft, evict: "last" },
});
