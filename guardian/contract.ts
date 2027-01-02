// The rules thing of a place, and the approval an agent's call waits for. From Guardian by Howaboua (MIT, `LICENSE`).

import {
	arr,
	bool,
	editor,
	invalid,
	method,
	nul,
	nullable,
	obj,
	oneOf,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { guardianPlugin } from "./plugin.ts";

export const Rule = obj({
	id: str({ min: 1, max: 100 }),
	/** `""` for shell commands, whichever tool runs them. */
	tool: str({ max: 300 }),
	/** A regular expression, `""` for every call. */
	pattern: str({ max: 4096 }),
	action: oneOf("block", "ask", "review"),
});

export const Rules = arr(Rule, { max: 200 });

const Model = obj({ provider: str<ProviderId>(), model: str<ModelId>() });
export type ReviewerModel = Static<typeof Model>;

/** The models that check calls. */
export const Reviewers = obj({
	/** Looks at every call; null: the conversation's own. */
	first: nullable(Model),
	/** Decides what the first would stop; null: the first's word stands. */
	second: nullable(Model),
});
export type Reviewers = Static<typeof Reviewers>;

export const NO_REVIEWERS: Reviewers = { first: null, second: null };

export function checkPattern(pattern: string): void {
	try {
		new RegExp(pattern);
	} catch {
		throw invalid("args", "guardian: not a regular expression", { message: messages.message("badPattern") });
	}
}

/** Only people make one or change it: an agent can't loosen its own rules. */
export const GuardianKind = guardianPlugin.thing("rules", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { rules: Rules, reviewers: Reviewers },
	methods: {
		setRules: method(obj({ rules: Rules }), nul()),
		setReviewers: method(obj({ reviewers: Reviewers }), nul()),
	},
	ticks: {
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["rules", "reviewers"],
			atLeast: viewer,
		},
		configure: {
			label: messages.message("tickConfigure"),
			for: "people",
			gives: ["rules", "reviewers", "setRules", "setReviewers"],
			atLeast: editor,
		},
	},
	input: obj({}),
	seed: { name: "Guardian", input: {} },
});

/** The longest call a person can judge whole. */
export const MAX_SHOWN = 20_000;

export const MAX_REASON = 2000;

export const ApprovalRequest = guardianPlugin.request("approval", {
	version: 1,
	input: obj({
		tool: str({ max: 300 }),
		call: str({ max: MAX_SHOWN }),
		/** What the checking model said, `""` when a rule asks. */
		because: str({ max: 1000 }),
	}),
	answer: obj({
		allow: bool(),
		/** Why not, for the agent; `""`: no reason given. */
		reason: str({ max: MAX_REASON }),
	}),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The waiting call learns the answer itself, so it starts no turn of its own.
	notice: false,
	title: messages.message("approvalTitle"),
	describe: ({ tool }) => `Run ${tool}?`,
	waiting: "Waiting for a person's approval",
});
