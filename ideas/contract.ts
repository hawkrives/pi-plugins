// The Pi's ideas (one thing, seeded): what a person reads and does with them, what an agent may ask, and the object
// that tells an owner's page where they are.

import {
	admin,
	arr,
	int,
	method,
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
import { ideasPlugin } from "./plugin.ts";

export { messages };

/** The most characters a title may have, and the most bytes a text. */
export const TITLE_MAX = 80;
export const TEXT_MAX = 16 * 1024;
/** How many ideas of one session's agents may be open at once. */
export const OPEN_PER_SESSION = 15;

const Path = str({ min: 1, max: 4096 });
const Title = str({ min: 1, max: TITLE_MAX });
/** At most `TEXT_MAX` bytes too: the server checks that. */
const Text = str({ min: 1, max: TEXT_MAX });
const Sources = arr(Path, { max: 20 });
export const IdeaId = str({ min: 1, max: 40 });

export const Idea = obj({
	idea: IdeaId,
	title: str(),
	/** The clones it is for. */
	sources: arr(str()),
	/** The new agent's prompt. */
	text: str(),
	/** The session whose agent recorded it; `""`: a person did. */
	session: str(),
	/** That session's name, or the person's, as it was then. */
	by: str(),
	createdAt: int(),
	/** Raised by every change: what a person saw is named by it. */
	revision: int(),
	state: oneOf("open", "dropped", "started"),
	/** When it was started or dropped; 0 while open. */
	endedAt: int(),
	/** The session of the task it became; `""` otherwise. */
	task: str(),
});
export type Idea = Static<typeof Idea>;

export const Listed = obj({ title: str(), repos: arr(str()), state: oneOf("open", "dropped") });
export type Listed = Static<typeof Listed>;

export const IdeasApp = ideasPlugin.view("app");

const Draft = { title: Title, text: Text, sources: Sources };

export const IdeasKind = ideasPlugin.thing("ideas", {
	version: 1,
	state: {
		/** The open ideas, newest first. */
		open: arr(Idea),
		/** The started and dropped ones, the latest first. */
		ended: arr(Idea),
	},
	methods: {
		add: method(obj(Draft), obj({ idea: IdeaId })),
		edit: method(obj({ idea: IdeaId, revision: int(), ...Draft })),
		drop: method(obj({ idea: IdeaId })),
		restore: method(obj({ idea: IdeaId })),
		/** Starts the idea's task, for the person who calls: only while it is still at `revision`. */
		start: method(obj({ idea: IdeaId, revision: int() }), obj({ session: SessionId })),
		/** For the calling agents: the open and dropped ideas for `repos` (left out: their task's). */
		list: method(obj({ repos: opt(Sources) }), arr(Listed)),
		/** For the calling agents: records an idea for `repos` (left out: their task's). */
		record: method(obj({ title: Title, prompt: Text, repos: opt(Sources) }), obj({ title: str() })),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["open", "ended", "add", "edit", "drop", "restore", "start"],
			atLeast: admin,
		},
		work: { label: messages.message("tickWork"), for: "agents", gives: ["list", "record"], atLeast: viewer },
	},
	seed: { name: "Ideas", input: {} },
});

/** Owners only: the ideas thing's id (`""` until it is made). */
export const IdeasHome = ideasPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str() },
	methods: {},
});
