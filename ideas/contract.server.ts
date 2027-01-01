// What other plugins' server code does with the ideas: reads them, and suggests what a person may do with them. For
// Dreaming. A suggestion changes no idea: only a person accepts it.

import { arr, bool, int, method, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { Evidence, Idea, IdeaId, SuggestionKind } from "./contract.ts";
import { ideasPlugin } from "./plugin.ts";

export const Suggested = obj({
	kind: SuggestionKind,
	/** The ideas it is about, each as it was read. */
	ideas: arr(obj({ idea: IdeaId, revision: int() })),
	/** `trim`: the idea itself. `merge`: the one that stays, which may be a started one. `done`: `""`. */
	keep: str(),
	/** What `keep` would say; both `""` when it stays as it is, as a started one does. */
	title: str(),
	text: str(),
	why: str(),
	evidence: arr(Evidence),
	/** Names what the suggestion rests on: one that a person turned down isn't made again with the same mark. */
	mark: str(),
});
export type Suggested = Static<typeof Suggested>;

/** Why a suggestion wasn't taken; `""`: it was. */
export const Taken = obj({ refused: str() });

export const IdeasReview = ideasPlugin.local("review", {
	version: 1,
	params: {},
	members: {
		/** The open ideas, and those started at or after `since`. */
		ideas: method(obj({ since: int() }), arr(Idea)),
		/** The ideas a suggestion waits on. */
		suggested: method(obj({}), arr(IdeaId)),
		/** How many suggestions wait for a person. */
		waiting: method(obj({}), int()),
		/** Keeps each that can be taken, in order; answers for each. */
		suggest: method(obj({ suggestions: arr(Suggested), dry: bool() }), arr(Taken)),
	},
});
