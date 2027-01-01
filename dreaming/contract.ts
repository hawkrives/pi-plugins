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
import { messages } from "./messages.ts";
import { dreamingPlugin } from "./plugin.ts";

export { messages };

export const LIMIT_MAX = 10;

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

export const Board = obj({
	running: oneOf("", "night", "preview"),
	/** Asked for and not started yet. */
	requested: oneOf("", "night", "preview"),
	/** Messages waiting to be read. */
	queued: int(),
	/** The latest first. */
	nights: arr(NightRecord),
	preview: union([Preview, nul()]),
});
export type Board = Static<typeof Board>;

export const EMPTY_BOARD: Board = { running: "", requested: "", queued: 0, nights: [], preview: null };

export const DreamingApp = dreamingPlugin.view("app");

export const DreamingKind = dreamingPlugin.thing("dreaming", {
	version: 1,
	state: { settings: Settings, board: Board },
	methods: {
		configure: method(Settings),
		/** Asks for a night now, or with `preview` for what one would propose, proposing nothing. */
		run: method(obj({ preview: bool() })),
		/** Does whatever is due now. */
		check: method(obj({})),
	},
	ticks: {
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["settings", "board", "configure", "run", "check"],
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

/** The morning's line in the Inbox. */
export const ReviewRequest = dreamingPlugin.request("review", {
	version: 1,
	input: obj({ count: int({ min: 1 }), url: str() }),
	answer: obj({ done: bool() }),
	answeredBy: { atLeast: admin },
	title: messages.message("requestTitle"),
	describe: ({ count }) => `${count} memory ${count === 1 ? "proposal" : "proposals"} to review`,
});
