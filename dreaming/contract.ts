// The Pi's dreaming (one thing, seeded): its settings and what the nights did, the object that tells an owner's page
// where it is, and the request that says in the morning that proposals wait.

import {
	admin,
	arr,
	bool,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Evidence, SuggestionKind } from "../ideas/contract.ts";
import { messages } from "./messages.ts";
import { dreamingPlugin } from "./plugin.ts";

export { messages };

export const LIMIT_MAX = 10;

/** The review of the ideas: whether it runs at night, and the ideas it may read. */
export const ReviewSettings = obj({
	on: bool(),
	/** An idea is read when every clone it is for is one of these. */
	repos: arr(str({ min: 1, max: 4096 }), { max: 200 }),
	/** Also ideas for no repository. */
	loose: bool(),
	/** Whether it asks about ideas that are still rough, of the same ones. */
	clarify: bool(),
});

export const Settings = obj({
	on: bool(),
	/** When the night starts, and when the person is told: "HH:MM" in the server's time zone. */
	time: str({ min: 5, max: 5 }),
	tellAt: str({ min: 5, max: 5 }),
	model: union([ModelChoice, nul()]),
	/** The sessions read are those right in one of these workspaces. */
	places: arr(str({ max: 100 }), { max: 200 }),
	/** The most proposals a night makes. */
	limit: int({ min: 1, max: LIMIT_MAX }),
	/** Memento's MCP endpoint, the file on the server's machine that holds its token, and its editor's address. */
	mementoUrl: str({ max: 2000 }),
	tokenFile: str({ max: 4096 }),
	editorUrl: str({ max: 2000 }),
	review: ReviewSettings,
});
export type Settings = Static<typeof Settings>;

export const FIRST_SETTINGS: Settings = {
	on: false,
	time: "03:00",
	tellAt: "08:00",
	model: null,
	places: [],
	limit: 3,
	mementoUrl: "",
	tokenFile: "",
	editorUrl: "",
	review: { on: false, repos: [], loose: false, clarify: false },
};

export const Proposal = obj({
	/** Memento's id; `""` when it wasn't answered. */
	id: str(),
	path: str(),
	title: str(),
	kind: oneOf("create", "patch"),
	/** As Memento last said. */
	status: str(),
});
export type Proposal = Static<typeof Proposal>;

export const Dropped = obj({ path: str(), why: str() });

export const Usage = obj({ input: int(), output: int(), cost: num() });

export const NightRecord = obj({
	at: int(),
	trigger: oneOf("night", "now"),
	outcome: oneOf("done", "nothing", "failed"),
	error: str(),
	messages: int(),
	facts: int(),
	proposals: arr(Proposal),
	dropped: arr(Dropped),
	usage: Usage,
});
export type NightRecord = Static<typeof NightRecord>;

/** What a night would propose now. */
export const Preview = obj({
	at: int(),
	error: str(),
	messages: int(),
	/** The facts the model picked out; not in a preview stored by 0.1. */
	found: opt(arr(str())),
	changes: arr(
		obj({ kind: oneOf("create", "patch"), path: str(), title: str(), body: str(), reason: str(), from: str() }),
	),
	dropped: arr(Dropped),
	usage: Usage,
});
export type Preview = Static<typeof Preview>;

/** One review of the ideas, or a preview of one. */
export const ReviewRecord = obj({
	at: int(),
	trigger: oneOf("night", "now", "preview"),
	outcome: oneOf("done", "nothing", "failed"),
	error: str(),
	/** The ideas it looked at. */
	ideas: int(),
	verdicts: arr(obj({ title: str(), verdict: oneOf("done", "partly", "obsolete", "open"), why: str() })),
	suggestions: arr(
		obj({
			kind: SuggestionKind,
			titles: arr(str()),
			title: str(),
			/** Left out of a record that isn't a preview: the Ideas page has it. */
			text: str(),
			why: str(),
			evidence: arr(Evidence),
		}),
	),
	/** What it asked, of which idea; not in a record of 0.4 or before. */
	asked: opt(arr(obj({ title: str(), questions: arr(str()) }))),
	/** The clones it couldn't read, and why. */
	skipped: arr(Dropped),
	dropped: arr(Dropped),
	usage: Usage,
});
export type ReviewRecord = Static<typeof ReviewRecord>;

/** A run: the memory's night or a preview of it, or the ideas' review or a preview of that. */
export const Run = oneOf("", "night", "preview", "review", "review-preview");
export type Run = Static<typeof Run>;

export const Board = obj({
	running: Run,
	/** Asked for and not started yet. */
	requested: Run,
	/** Messages waiting to be read. */
	queued: int(),
	/** The latest first. */
	nights: arr(NightRecord),
	preview: union([Preview, nul()]),
	/** Whether the Ideas plugin is there to review. */
	hasIdeas: bool(),
	/** The latest first. */
	reviews: arr(ReviewRecord),
	reviewPreview: union([ReviewRecord, nul()]),
});
export type Board = Static<typeof Board>;

export const EMPTY_BOARD: Board = {
	running: "",
	requested: "",
	queued: 0,
	nights: [],
	preview: null,
	hasIdeas: false,
	reviews: [],
	reviewPreview: null,
};

export const DreamingApp = dreamingPlugin.view("app");

export const DreamingKind = dreamingPlugin.thing("dreaming", {
	version: 1,
	state: { settings: Settings, board: Board },
	methods: {
		configure: method(Settings),
		/** Asks for a night now, or with `preview` for what one would propose, proposing nothing. */
		run: method(obj({ preview: bool() })),
		/** The same for the ideas. */
		review: method(obj({ preview: bool() })),
		/** Does whatever is due now. */
		check: method(obj({})),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["settings", "board", "configure", "run", "review", "check"],
			atLeast: admin,
		},
	},
	seed: { name: "Dreaming", input: {} },
});

/** Owners only: the thing's id (`""` until it is made). */
export const DreamingHome = dreamingPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: str() },
	methods: {},
});

/** What waits for the person: proposals in Memento (`url`: its editor, `""` when none wait) and suggestions in Ideas. */
export const ReviewInput = obj({ count: int({ min: 0 }), url: str(), ideas: int({ min: 0 }) });
export type ReviewInput = Static<typeof ReviewInput>;

/** The morning's line in the Inbox. Version 2: `ideas`. */
export const ReviewRequest = dreamingPlugin.request("review", {
	version: 2,
	migrate: {
		input: (old) => ({ ...(old as Omit<ReviewInput, "ideas">), ideas: 0 }),
		answer: (old) => old as { done: boolean },
	},
	input: ReviewInput,
	answer: obj({ done: bool() }),
	answeredBy: { atLeast: admin },
	title: messages.message("requestTitle"),
	describe: ({ count, ideas }) => {
		const memory = count === 0 ? [] : [`${count} memory ${count === 1 ? "proposal" : "proposals"}`];
		const more = ideas === 0 ? [] : [`${ideas} ${ideas === 1 ? "idea" : "ideas"}`];
		return `${[...memory, ...more].join(" and ")} to review`;
	},
});
