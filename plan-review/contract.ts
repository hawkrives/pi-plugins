// The plans a session's agent has handed over, as the page follows them, and the tool that hands one over. Each plan is a
// document of the session; what is reviewed is its text at the time it was handed over.

import {
	agentTool,
	arr,
	int,
	method,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { messages } from "./messages.ts";
import { planReviewPlugin } from "./plugin.ts";
import type { Review } from "./review.ts";

export { messages };

/** The most characters of a plan, of a note, and of the words selected for one. */
export const PLAN_MAX = 200_000;
export const TEXT_MAX = 8000;
export const WORDS_MAX = 2000;
/** The most notes a person has on one plan. */
export const NOTES_MAX = 200;

export const Verdict = oneOf("approved", "changes");

/** A plan as it was last handed over. */
export const Plan = obj({
	plan: DocumentId,
	name: str(),
	/** From 1, one more each time it is handed over. */
	round: int(),
	at: int(),
	/** The last round before this one that got a verdict; 0: none. */
	since: int(),
	/** `""`: it waits for one. */
	verdict: oneOf("", "approved", "changes"),
	/** Who gave it; `""` while it waits. */
	by: str(),
});
export type Plan = Static<typeof Plan>;

export const NoteId = str({ min: 1, max: 40 });

/** A person's note that isn't sent yet, on lines of a plan. */
export const Note = obj({
	note: NoteId,
	plan: DocumentId,
	/** The round its lines are of. An older one than the plan's: the plan has changed there. */
	round: int(),
	start: int(),
	end: int(),
	/** Those lines. */
	quote: str(),
	/** The words selected in them; `""`: the lines as a whole. */
	words: str(),
	text: str(),
});
export type Note = Static<typeof Note>;

const Text = str({ min: 1, max: TEXT_MAX });
const Line = int({ min: 1 });

/** What a session's agent has handed over, for the people who are in on the session. Each sees their own notes. */
export const PlanReview = planReviewPlugin.remote("review", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The one handed over last first. */
		plans: arr(Plan),
		/** The caller's, oldest first. */
		notes: arr(Note),
	},
	methods: {
		/** A round's text. */
		text: method(obj({ plan: DocumentId, round: int() }), str()),
		/** Notes something on lines of a round; if the plan has a newer one, the note goes where the lines are now. */
		add: method(
			obj({
				plan: DocumentId,
				round: int(),
				start: Line,
				end: Line,
				words: str({ max: WORDS_MAX }),
				text: Text,
			}),
		),
		edit: method(obj({ note: NoteId, text: Text })),
		remove: method(obj({ note: NoteId })),
		/**
		 * Gives the plan's verdict and sends it with the caller's notes to the session's agent, as their message. `seen`:
		 * the message as the caller was shown it; any other isn't sent.
		 */
		send: method(
			obj({
				plan: DocumentId,
				round: int(),
				verdict: Verdict,
				whole: str({ max: TEXT_MAX }),
				seen: str(),
			}),
		),
	},
});

/** A review in the transcript, as its person's message. */
export const PlanReviewEntry = planReviewPlugin.entry<Review>("review");

/** What a submitted plan's card opens. */
export const Submitted = obj({ plan: DocumentId, name: str(), round: int() });
export type Submitted = Static<typeof Submitted>;

/** The agents' side: whether they may hand plans over. One for the Pi; hidden in a place, its agents have no such tool. */
export const PlanReviewToolsKind = planReviewPlugin.thing("tools", {
	version: 1,
	state: {},
	methods: {
		/** For the calling agents: hands over a document of their session as it is now. */
		submit: method(obj({ document: DocumentId }), Submitted),
	},
	ticks: {
		work: { label: messages.message("tickWork"), for: "agents", gives: ["submit"], atLeast: viewer },
	},
	seed: { name: "Plan review", input: {} },
});

export const SUBMIT_TOOL = agentTool(PlanReviewToolsKind.name, "submit");
