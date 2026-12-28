// What a session's worker tells the server: the messages of its conversations, and that it is working. For the plugin's
// own facets.

import {
	arr,
	bool,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { dreamingPlugin } from "./plugin.ts";

export const QueuedMessage = obj({
	entry: int({ min: 1 }),
	role: oneOf("person", "agent"),
	person: str(),
	at: int({ min: 0 }),
	text: str({ max: 20_000 }),
});
export type QueuedMessage = Static<typeof QueuedMessage>;

/**
 * Where a conversation has been read to: entries up to `through` are done. `read`: whether messages at or after `since`
 * are wanted; else they are passed over.
 */
export const Mark = obj({ through: int({ min: 0 }), read: bool(), since: int({ min: 0 }) });
export type Mark = Static<typeof Mark>;

export const Feed = dreamingPlugin.remote("feed", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		/** `null` while dreaming is off. */
		mark: method(obj({ conversation: str({ max: 40 }) }), union([Mark, nul()])),
		add: method(
			obj({ conversation: str({ max: 40 }), through: int({ min: 1 }), messages: arr(QueuedMessage, { max: 100 }) }),
		),
		/** The session's agents are working; said again while they are. */
		beat: method(obj({})),
	},
});
