// The reader (one thing, seeded): what an agent asks of it, the request a person answers, and what a person sees and
// ends in a session.

import {
	admin,
	agentTool,
	arr,
	bool,
	int,
	invalid,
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
import { sessionReaderPlugin } from "./plugin.ts";

export { messages };

/** One thing said in a session: `from` who said it, or a tool `call`, its `result`, or one that `failed`. */
export const Item = obj({
	entry: int(),
	at: int(),
	from: oneOf("person", "agent", "subagent", "conversation", "plugin", "assistant", "call", "result", "failed"),
	name: str(),
	text: str(),
});
export type Item = Static<typeof Item>;

export const Read = obj({
	/** What an agent is told about what follows. */
	note: opt(str()),
	name: str(),
	/** `waiting`: a request of its agent's is open for a person. */
	state: oneOf("working", "waiting", "idle"),
	items: arr(Item),
	/** The newest entry looked at: `after` for the next call. */
	last: int(),
	/** Newer entries than `last` are there now. */
	more: bool(),
});
export type Read = Static<typeof Read>;

export const ReadInput = obj({ session: SessionId, after: opt(int({ min: 0 })) });

export const Check = obj({
	/** No person needs to be asked. */
	allowed: bool(),
	name: str(),
});

export const ReaderKind = sessionReaderPlugin.thing("reader", {
	version: 1,
	state: {},
	methods: {
		check: method(obj({ session: SessionId }), Check),
		/** Acts on the yes to `request`. */
		allow: method(obj({ request: str() })),
		read: method(ReadInput, Read),
	},
	ticks: {
		use: { label: messages.message("tickUse"), for: "agents", gives: ["check", "allow", "read"], atLeast: viewer },
	},
	seed: { name: "Session reader", input: {} },
});

export const READ_TOOL = agentTool(ReaderKind.name, "read");

export const Lasts = oneOf("hour", "day", "ended");
export type Lasts = Static<typeof Lasts>;

/** `session`: the one the person was shown and said yes or no to. */
export const ReadAnswer = obj({ allow: bool(), session: SessionId, lasts: opt(Lasts) });
export type ReadAnswer = Static<typeof ReadAnswer>;

export const ReadRequestInput = obj({ session: SessionId, name: str() });
export type ReadRequestInput = Static<typeof ReadRequestInput>;

/** May this session read that one? Only someone who may read that one themselves can say yes. */
export const ReadRequest = sessionReaderPlugin.request("read", {
	version: 1,
	input: ReadRequestInput,
	answer: ReadAnswer,
	validateAnswer: (input, answer) => {
		if (answer.session !== input.session)
			throw invalid("args", "session-reader: that is not the session asked about");
	},
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself.
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ name }) => `Read the session ${JSON.stringify(name)}`,
	waiting: "Waiting for a person to allow the reading",
});

/** A session another may read. `until`: when that ends, `0` when a person must end it. */
export const Grant = obj({ session: SessionId, name: str(), by: str(), until: int() });
export type Grant = Static<typeof Grant>;

/** What session `session` may read because a person said yes, for whoever is let in on it. */
export const SessionReads = sessionReaderPlugin.remote("session-reads", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { grants: arr(Grant) },
	methods: {
		end: method(obj({ target: SessionId })),
	},
});
