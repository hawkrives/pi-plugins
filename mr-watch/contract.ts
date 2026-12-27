// What MR watch shows: one thing per Pi (seeded), and the object that tells an owner's page where it is.

import { admin, arr, bool, method, obj, oneOf, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { mrWatchPlugin } from "./plugin.ts";

export { messages };

/** One watched MR, as the Tasks page shows it. */
export const Row = obj({
	session: SessionId,
	repo: str({ max: 100 }),
	label: str(),
	url: str(),
	lifecycle: oneOf("open", "merged", "closed"),
	/** How its pipeline ended; `running` while it does, `none` when it has none. */
	pipeline: oneOf("none", "running", "passed", "failed", "manual", "canceled", "skipped"),
	conflict: bool(),
	/** Its news waits for the session to be restored. */
	held: bool(),
	/** Why it can't be read; empty while it can. */
	problem: str(),
});
export type Row = Static<typeof Row>;

export const Board = obj({
	rows: arr(Row),
	/** The sessions whose task's work has all merged. */
	ready: arr(SessionId),
	/** Repositories whose MRs can't be searched for, and why. */
	problems: arr(obj({ session: SessionId, repo: str(), words: str() })),
});
export type Board = Static<typeof Board>;

export const MrWatchKind = mrWatchPlugin.thing("watch", {
	version: 1,
	state: { board: Board },
	methods: {
		/** Does whatever is due now: searches, looks and sends. */
		check: method(obj({})),
	},
	ticks: {
		manage: { label: messages.message("tickManage"), for: "people", gives: ["board", "check"], atLeast: admin },
	},
	seed: { name: "MR watch", input: {} },
});

/** Owners only: the thing's id (`""` until it is made). */
export const MrWatchHome = mrWatchPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str() },
	methods: {},
});
