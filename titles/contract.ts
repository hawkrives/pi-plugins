// What a session's worker and the coding rail ask the server for.

import { method, nul, obj, Server, SessionId, str, union } from "@earendil-works/pi-roam/v1";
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
