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
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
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
	/**
	 * `dropped`: a person said no to it, so agents can't record its title again. `done`: it is there already; they can.
	 * `merged`: the idea `into` covers it.
	 */
	state: oneOf("open", "dropped", "done", "merged", "started"),
	/** When it was started or ended; 0 while open. */
	endedAt: int(),
	/** The session of the task it became; `""` otherwise. */
	task: str(),
	/** The idea it was merged into; `""` otherwise. */
	into: str(),
	/** Whether a model wrote its text anew, which a person accepted. */
	rewritten: bool(),
	/** The session whose agent is working on it; `""`: none. Only an open idea is claimed. */
	claim: str(),
	/** That session's name as it was then. */
	claimedBy: str(),
	/** Whether the session that recorded it is on the other machine; its task's; the one that claimed it. */
	away: bool(),
	taskAway: bool(),
	claimAway: bool(),
	/** Whether it goes to the other machine although it is for no repository. */
	ticked: bool(),
});
export type Idea = Static<typeof Idea>;

export const Listed = obj({
	idea: IdeaId,
	title: str(),
	repos: arr(str()),
	state: oneOf("open", "dropped"),
	claim: str(),
	claimedBy: str(),
});
export type Listed = Static<typeof Listed>;

/** One idea as an agent reads it: `asks`, an edit of it by this agent waits for a person. */
export const Read = obj({
	idea: IdeaId,
	title: str(),
	prompt: str(),
	repos: arr(str()),
	state: oneOf("open", "dropped", "done", "merged", "started"),
	revision: int(),
	asks: bool(),
	claim: str(),
	claimedBy: str(),
});
export type Read = Static<typeof Read>;

/** What an idea says. */
export const Content = obj({ title: str(), text: str(), sources: arr(str()) });
export type Content = Static<typeof Content>;

/** An idea that changed on both machines: what the other one has. Its repositories go by their projects' names. */
const Theirs = obj({ title: str(), text: str(), repos: arr(str()) });
export const Conflict = obj({ idea: IdeaId, theirs: Theirs });
export type Conflict = Static<typeof Conflict>;

/** How this Pi syncs with the other one. */
export const SyncStatus = obj({
	/** `main` is asked, and `other` asks. */
	side: oneOf("none", "main", "other"),
	/** Whose repositories' ideas go, as `<host>/<owner>`. */
	owners: arr(str()),
	/** Main's, at the other machine. */
	address: str(),
	/** The other machine's name; `""` until they spoke. */
	peer: str(),
	lastAt: int(),
	/** Why the last sync failed; `""`: it didn't. */
	problem: str(),
	/** How many ideas main didn't take: its own list has no such owner. */
	refused: int(),
});
export type SyncStatus = Static<typeof SyncStatus>;

/** An idea that would go to the other machine, as a person is asked about it. */
export const Would = obj({ idea: IdeaId, title: str(), sources: arr(str()), by: str() });
export type Would = Static<typeof Would>;

const Owners = arr(str({ min: 1, max: 300 }), { max: 50 });

/** What backs a suggestion: the part of an idea that is done, and the line of a clone's main branch that says so. */
export const Evidence = obj({ part: str(), source: str(), path: str(), quote: str() });
export type Evidence = Static<typeof Evidence>;

/** `done`: it is there already. `trim`: part of it is. `merge`: one idea covers the others. `clarify`: answers worked in.
 * `obsolete`: it is about something that is gone. */
export const SuggestionKind = oneOf("done", "trim", "merge", "clarify", "obsolete");

/** The most characters of an answer. */
export const ANSWER_MAX = 2000;

/** What is asked about an idea that is still rough. */
export const AskedOf = obj({
	idea: IdeaId,
	questions: arr(obj({ question: str(), options: arr(str()) })),
	at: int(),
});
export type AskedOf = Static<typeof AskedOf>;

/** What a person may do with some ideas. It goes when one of them changes. */
export const Suggestion = obj({
	suggestion: IdeaId,
	kind: SuggestionKind,
	ideas: arr(IdeaId),
	/** The idea that stays; `""` for `done` and `obsolete`. */
	keep: str(),
	/** What `keep` would say; `""`: as it does now. */
	title: str(),
	text: str(),
	why: str(),
	evidence: arr(Evidence),
	at: int(),
});
export type Suggestion = Static<typeof Suggestion>;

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

/** How an idea ends without a task. */
export const EndedAs = oneOf("dropped", "done");
export type EndedAs = Static<typeof EndedAs>;

/** The most ideas one call may ask to drop. */
export const DROP_MAX = 20;
const DropIds = arr(IdeaId, { min: 1, max: DROP_MAX });
const Why = str({ min: 1, max: 2000 });

/** An agent's wish to take ideas off the list: as what, why, and each as it was when the person was asked. */
export const DropInput = obj({
	as: EndedAs,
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
		/** The started and ended ones, the latest first. */
		ended: arr(Idea),
		/** The sessions in which a person is telling an agent an idea, newest first. */
		chats: arr(SessionId),
		/** What waits for a person's yes or no, the latest first. */
		suggestions: arr(Suggestion),
		/** The questions that wait for answers, the latest first. */
		questions: arr(AskedOf),
		sync: SyncStatus,
		/** The ideas that changed on both machines. */
		conflicts: arr(Conflict),
	},
	methods: {
		add: method(obj(Draft), obj({ idea: IdeaId })),
		edit: method(obj({ idea: IdeaId, revision: int(), ...Draft })),
		drop: method(obj({ idea: IdeaId })),
		/** Ends an open or dropped idea as done. */
		markDone: method(obj({ idea: IdeaId })),
		restore: method(obj({ idea: IdeaId })),
		/** For the calling agents: claims an open idea for their session, which no other then may. */
		claim: method(obj({ idea: IdeaId })),
		/** Ends a claim: a session's agents their own, a person any. */
		unclaim: method(obj({ idea: IdeaId })),
		/** Releases the claims of sessions that are archived or removed. */
		prune: method(obj({})),
		/** Does what the suggestion says; `title` and `text`: the idea that stays, as the person left it. */
		accept: method(obj({ suggestion: IdeaId, title: str(), text: str() })),
		/** Turns the suggestion down: the ideas stay as they are. */
		decline: method(obj({ suggestion: IdeaId })),
		/** Answers an idea's questions, in their order; `""`: not that one. */
		answer: method(obj({ idea: IdeaId, answers: arr(str({ max: ANSWER_MAX }), { max: 10 }) })),
		/** Asks nothing more about the idea until it changes. */
		leaveRough: method(obj({ idea: IdeaId })),
		/**
		 * Starts the idea's task, for the person who calls: only while it is still at `revision`. `anyway`: also when the
		 * other machine, which may have started it, can't be reached.
		 */
		start: method(obj({ idea: IdeaId, revision: int(), anyway: opt(bool()) }), obj({ session: SessionId })),
		/** The ideas that would go to the other machine with `owners` listed, and the owners as they are kept. */
		wouldShare: method(obj({ owners: Owners }), obj({ owners: arr(str()), ideas: arr(Would) })),
		/** Lists `owners`, unless an idea would go that isn't in `seen`. */
		share: method(obj({ owners: Owners, seen: arr(IdeaId, { max: 5000 }) })),
		/** Lets another Pi sync with this one; the token it needs, told this once. */
		letIn: method(obj({}), obj({ token: str() })),
		/** Syncs with the Pi at `address`. */
		connect: method(obj({ address: str({ max: 500 }), token: str({ max: 200 }) })),
		/** Ends the sync. Both keep what they have. */
		disconnect: method(obj({})),
		syncNow: method(obj({})),
		/** Whether an idea for no repository goes to the other machine. */
		tick: method(obj({ idea: IdeaId, on: bool() })),
		/** Writes what a person chose between two versions: this one at `revision`, and `theirs`. */
		settle: method(obj({ idea: IdeaId, revision: int(), ...Draft, theirs: Theirs })),
		/** For the calling agents: whether the other machine has yet to hear of their claim. */
		unconfirmed: method(obj({ idea: IdeaId }), bool()),
		/** Makes a session whose agent asks the caller about an idea and files it. The page sends its first message. */
		chat: method(obj({ model: opt(ModelChoice) }), obj({ session: SessionId })),
		/** Takes a chat off the list and archives its session. */
		endChat: method(obj({ session: SessionId })),
		/** For the calling agents: whether their session is such a chat. */
		chatting: method(obj({}), bool()),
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
		/** For the calling agents: what a person is asked before these end as `as`; each must be open. */
		previewDrop: method(obj({ ideas: DropIds, as: EndedAs, why: Why }), DropInput),
		/**
		 * For the calling agents: ends the ideas a person was shown as they were shown it, once they said yes to
		 * `request`. All of them, or none if one changed since.
		 */
		dropAllowed: method(
			obj({
				request: str(),
				as: EndedAs,
				ideas: arr(obj({ idea: IdeaId, revision: int() }), { max: DROP_MAX }),
			}),
		),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: [
				"open",
				"ended",
				"chats",
				"add",
				"edit",
				"drop",
				"markDone",
				"restore",
				"unclaim",
				"prune",
				"start",
				"chat",
				"endChat",
				"suggestions",
				"accept",
				"decline",
				"questions",
				"answer",
				"leaveRough",
				"sync",
				"conflicts",
				"wouldShare",
				"share",
				"letIn",
				"connect",
				"disconnect",
				"syncNow",
				"tick",
				"settle",
			],
			atLeast: admin,
		},
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: [
				"list",
				"record",
				"read",
				"preview",
				"revise",
				"previewDrop",
				"dropAllowed",
				"chatting",
				"claim",
				"unclaim",
				"unconfirmed",
			],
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

/** Drop these ideas, or mark them as done? Asked every time, also for the agent's own. Version 2: the input's `as`. */
export const DropRequest = ideasPlugin.request("drop", {
	version: 2,
	migrate: {
		input: (old) => ({ ...(old as Omit<DropInput, "as">), as: "dropped" as const }),
		answer: (old) => old as { allow: boolean },
	},
	input: DropInput,
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("dropTitle"),
	describe: ({ as, ideas }) => {
		const which = ideas.length === 1 ? `the idea ${JSON.stringify(ideas[0]!.title)}` : `${ideas.length} ideas`;
		return as === "done" ? `Mark ${which} as done` : `Drop ${which}`;
	},
	waiting: "Waiting for a person to decide on the ideas",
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
