// One board per Pi holding the Claude sign-in and running dictations, and the object that tells an owner's page
// where it is.

import { admin, bool, method, obj, oneOf, Server, str } from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { dictationPlugin } from "./plugin.ts";

export { messages };

export const Problem = oneOf("", "signInAgain", "unreachable", "ended");
export type Problem = "" | "signInAgain" | "unreachable" | "ended";

/** The most base64 one `send` carries: 2 s of 16 kHz 16-bit mono. */
export const MAX_CHUNK = 90_000;
const Id = str({ max: 40 });
/** What was heard so far (after `finish`: all of it). */
const Heard = obj({ text: str(), problem: Problem });

export const Status = obj({ signedIn: bool() });

export const BoardView = dictationPlugin.view("board");

export const BoardKind = dictationPlugin.thing("board", {
	version: 1,
	state: { status: Status },
	methods: {
		/** Keeps the caller's finished Claude sign-in. */
		signIn: method(obj({ attempt: AttemptId })),
		signOut: method(),
		/** Opens a dictation; `id` is `""` when `problem` says why not. */
		start: method(obj({ language: str({ max: 12 }) }), obj({ id: Id, problem: Problem })),
		/** The next audio: base64 of 16 kHz 16-bit little-endian mono PCM. */
		send: method(obj({ id: Id, audio: str({ max: MAX_CHUNK }) }), Heard),
		finish: method(obj({ id: Id }), Heard),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["status"], atLeast: admin },
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["read", "signIn", "signOut", "start", "send", "finish"],
			atLeast: admin,
		},
	},
	seed: { name: "Dictation", input: {} },
});

/** Owners only: the board's id (`""` until it is made). */
export const DictationHome = dictationPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { board: str() },
	methods: {},
});
