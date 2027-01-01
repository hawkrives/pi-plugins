// The Pi's ideas (one thing, seeded): what a person reads and does with them, what an agent may ask, and the object
// that tells an owner's page where they are.

import {
	admin,
	agentTool,
	arr,
	bool,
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

export const Listed = obj({ idea: IdeaId, title: str(), repos: arr(str()), state: oneOf("open", "dropped") });
export type Listed = Static<typeof Listed>;

/** One idea as an agent reads it: `asks`, an edit of it by this agent waits for a person. */
export const Read = obj({
	idea: IdeaId,
	title: str(),
	prompt: str(),
	repos: arr(str()),
	state: oneOf("open", "dropped", "started"),
	revision: int(),
	asks: bool(),
});
export type Read = Static<typeof Read>;

/** What an idea says. */
export const Content = obj({ title: str(), text: str(), sources: arr(str()) });
export type Content = Static<typeof Content>;

/** An agent's edit: what the idea says at `revision`, and what it would say. */
export const EditInput = obj({ idea: IdeaId, revision: int(), before: Content, after: Content });
export type EditInput = Static<typeof EditInput>;

/** An agent's edit as it asks for it: what is left out stays. */
const Change = {
	idea: IdeaId,
	revision: int(),
	title: opt(Title),
	prompt: opt(Text),
	repos: opt(Sources),
};

/** The most ideas one call may ask to drop. */
export const DROP_MAX = 20;
const DropIds = arr(IdeaId, { min: 1, max: DROP_MAX });
const Why = str({ min: 1, max: 2000 });

/** An agent's wish to drop ideas: why, and each as it was when the person was asked. */
export const DropInput = obj({
	why: Why,
	ideas: arr(obj({ idea: IdeaId, revision: int(), title: str(), text: str(), sources: arr(str()) }), {
		min: 1,
		max: DROP_MAX,
	}),
});
export type DropInput = Static<typeof DropInput>;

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
		record: method(obj({ title: Title, prompt: Text, repos: opt(Sources) }), obj({ idea: IdeaId, title: str() })),
		/** For the calling agents: one idea's current text. */
		read: method(obj({ idea: IdeaId }), Read),
		/** For the calling agents: what an edit would change, and whether a person is asked; refused as `revise` is. */
		preview: method(obj(Change), obj({ asks: bool(), input: EditInput })),
		/**
		 * For the calling agents: edits an open idea that is still at `revision`. Their own session's, if no person has
		 * edited it; any other once a person said yes to `request`.
		 */
		revise: method(obj({ ...Change, request: opt(str()) }), obj({ title: str() })),
		/** For the calling agents: what a person is asked before these are dropped; each must be open. */
		previewDrop: method(obj({ ideas: DropIds, why: Why }), DropInput),
		/**
		 * For the calling agents: drops the ideas a person was shown, once they said yes to `request`. All of them, or none
		 * if one changed since.
		 */
		dropAllowed: method(
			obj({ request: str(), ideas: arr(obj({ idea: IdeaId, revision: int() }), { max: DROP_MAX }) }),
		),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["open", "ended", "add", "edit", "drop", "restore", "start"],
			atLeast: admin,
		},
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: ["list", "record", "read", "preview", "revise", "previewDrop", "dropAllowed"],
			atLeast: viewer,
		},
	},
	seed: { name: "Ideas", input: {} },
});

/** The editing tool's installed name: the gate's key. */
export const EDIT_TOOL = agentTool(IdeasKind.name, "edit");

/** Make this edit? Asked for an idea the agent didn't record, or one a person has edited. */
export const EditRequest = ideasPlugin.request("edit", {
	version: 1,
	input: EditInput,
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("editTitle"),
	describe: ({ before }) => `Edit the idea ${JSON.stringify(before.title)}`,
	waiting: "Waiting for a person to allow the edit",
});

/** The dropping tool's installed name: the gate's key. */
export const DROP_TOOL = agentTool(IdeasKind.name, "drop");

/** Drop these ideas? Asked every time, also for the agent's own. */
export const DropRequest = ideasPlugin.request("drop", {
	version: 1,
	input: DropInput,
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("dropTitle"),
	describe: ({ ideas }) =>
		ideas.length === 1 ? `Drop the idea ${JSON.stringify(ideas[0]!.title)}` : `Drop ${ideas.length} ideas`,
	waiting: "Waiting for a person to allow dropping",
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
