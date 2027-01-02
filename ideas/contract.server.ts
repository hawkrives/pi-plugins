// What other plugins' server code does with the ideas: reads them, and suggests what a person may do with them. For
// Dreaming. A suggestion changes no idea: only a person accepts it.

import { arr, bool, int, method, obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { Evidence, Idea, IdeaId, SuggestionKind } from "./contract.ts";
import { ideasPlugin } from "./plugin.ts";

export const Suggested = obj({
	kind: SuggestionKind,
	/** The ideas it is about, each as it was read. */
	ideas: arr(obj({ idea: IdeaId, revision: int() })),
	/** `trim`: the idea itself. `merge`: the one that stays, which may be a started one. `done` and
	 * `obsolete`: `""`. */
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

export const Question = obj({ question: str(), options: arr(str()), answer: str() });
export type Question = Static<typeof Question>;

/** An idea that was asked about: every question so far, those of an earlier round first. */
export const AskedIdea = obj({
	idea: IdeaId,
	round: int(),
	/** `settled`: its answers were worked in. `rough`: the person wants it left. */
	state: oneOf("asked", "answered", "settled", "rough"),
	questions: arr(Question),
});
export type AskedIdea = Static<typeof AskedIdea>;

/** The most rounds of questions about one idea. */
export const ROUNDS = 2;

export const IdeasReview = ideasPlugin.local("review", {
	version: 1,
	params: {},
	members: {
		/** The open ideas, and those started at or after `since`. */
		ideas: method(obj({ since: int() }), arr(Idea)),
		/** The ideas a suggestion waits on. */
		suggested: method(obj({}), arr(IdeaId)),
		/** What was asked about ideas since they last changed. */
		asked: method(obj({}), arr(AskedIdea)),
		/** Asks about an open idea still at `revision`: first questions, or a second round once the first was answered. */
		ask: method(
			obj({ idea: IdeaId, revision: int(), questions: arr(obj({ question: str(), options: arr(str()) })) }),
			Taken,
		),
		/** How many suggestions and ideas with questions wait for a person. */
		waiting: method(obj({}), int()),
		/** Keeps each that can be taken, in order; answers for each. */
		suggest: method(obj({ suggestions: arr(Suggested), dry: bool() }), arr(Taken)),
	},
});
