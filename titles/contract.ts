// What a session's worker and the coding rail ask the server for, and what the page asks a session's worker.

import {
	arr,
	bool,
	int,
	method,
	nul,
	nullable,
	obj,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { titlesPlugin } from "./plugin.ts";

/** The most of one message a title is read from. */
export const SAID_MAX = 1000;

export const Titles = titlesPlugin.remote("titles", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	/** The session of the worker that asks; `null` for a person. */
	admission: obj({ session: union([SessionId, nul()]) }),
	methods: {
		/** A worker's: its session's first message said `said`. Answers at once; the title comes by itself. */
		first: method(obj({ said: str({ max: SAID_MAX }) })),
		/** A person's: names `session` from what was said in it, whatever its name. */
		rename: method(obj({ session: SessionId }), obj({ name: str() })),
	},
});

/**
 * A run by its last step, as Pi names it (a call's id, `t:<time>` for a thought), and the entry it lies before. `whole`:
 * the run is its turn's work, the agent's notes in it too (Pi's "Answers only"), from the turn's start or from step `after`,
 * the last of the run before it in the same turn.
 */
export const RunAsked = obj({
	last: str({ min: 1, max: 400 }),
	before: nullable(int()),
	whole: opt(bool()),
	after: opt(str({ max: 400 })),
});
export type RunAsked = Static<typeof RunAsked>;

/** How many runs are asked about at once: they share one request to the model. */
export const RUNS_MAX = 10;

/** A line for each run asked about, in order; `""`: there is none to be had; `null`: ask again, it isn't written yet. */
export const Doings = titlesPlugin.remote("doings", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { lines: method(obj({ runs: arr(RunAsked, { min: 1, max: RUNS_MAX }) }), arr(nullable(str()))) },
	ticks: { send: { gives: ["lines"] } },
});
