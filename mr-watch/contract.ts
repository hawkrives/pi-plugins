// What MR watch shows: one thing per Pi (seeded), and the object that tells an owner's page where it is.

import {
	admin,
	arr,
	bool,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { mrWatchPlugin } from "./plugin.ts";

export { messages };

/** One session's watch of one MR, as the pages show it. */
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
	muted: opt(bool()),
	/** The session only waits for it to end. */
	untilMerged: opt(bool()),
	issue: opt(bool()),
	/** The session's name; none: it is deleted. */
	name: opt(str()),
	/** It is archived or deleted. */
	archived: opt(bool()),
	/** How many `/mosa` commands wait for it. */
	commands: opt(num()),
});
export type Row = Static<typeof Row>;

/** Whether `/mosa` comments are taken, and how one starts. */
export const Settings = obj({ commands: bool(), prefix: str() });
export type Settings = Static<typeof Settings>;

export const Board = obj({
	rows: arr(Row),
	/** The sessions whose task's work has all merged. */
	ready: arr(SessionId),
	/** Repositories whose MRs can't be searched for, and why. */
	problems: arr(obj({ session: SessionId, repo: str(), words: str(), name: opt(str()) })),
});
export type Board = Static<typeof Board>;

const Url = str({ min: 1, max: 2000 });
const Said = obj({ text: str() });

const Forge = oneOf("github", "gitlab");

/** Where a task's work stands, for the buttons and facts of Replies (`work.ts`). */
export const SessionWork = obj({
	/** The open request to look at. */
	request: opt(obj({ number: num(), url: str(), forge: Forge })),
	/** There is work with no request, which would open on this forge. */
	open: opt(Forge),
	/** Something merged and nothing is left unmerged. */
	ready: bool(),
	facts: arr(str()),
	/** Something would be left behind or isn't over, so the session shouldn't be archived. */
	holds: bool(),
});
export type SessionWork = Static<typeof SessionWork>;

export const MrWatchApp = mrWatchPlugin.view("app");

export const MrWatchKind = mrWatchPlugin.thing("watch", {
	version: 1,
	state: { board: Board, settings: Settings },
	methods: {
		/** Does whatever is due now: searches, looks and sends. */
		check: method(obj({})),
		/** Where the task of `session` stands; all false for a session with no task. */
		sessionWork: method(obj({ session: SessionId }), SessionWork),
		/** Turns `/mosa` comments on or off. On, they go in under the caller's name. */
		configure: method(obj({ commands: bool(), prefix: str({ min: 1, max: 30, pattern: "^\\S+$" }) })),
		/** As `mute` and `unwatch`, for a person, on the watch of the session named. */
		muteFor: method(obj({ session: SessionId, url: Url, muted: bool() })),
		stopFor: method(obj({ session: SessionId, url: Url })),
		/** For the calling agents: their session watches the MR at `url`. */
		watch: method(obj({ url: Url, untilMerged: opt(bool()), take: opt(bool()) }), Said),
		/** Stops the calling session's watch of it, or the owner's if it has none. */
		unwatch: method(obj({ url: Url }), Said),
		mute: method(obj({ url: Url, muted: bool() }), Said),
		/** Every watched MR, and who watches it. */
		list: method(obj({}), Said),
		/** The MR's state now, with its latest comments. It need not be watched. */
		show: method(obj({ url: Url }), Said),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["board", "check", "sessionWork", "settings", "configure", "muteFor", "stopFor"],
			atLeast: admin,
		},
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: ["watch", "unwatch", "mute", "list", "show"],
			atLeast: viewer,
		},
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
