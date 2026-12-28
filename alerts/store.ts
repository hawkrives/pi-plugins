// What is kept: the settings and this Pi's sealed push key, the devices, what waits to be sent, and the last sends.

import { int, json, str } from "@earendil-works/pi-roam/v1";
import { Sealed } from "@earendil-works/pi-roam/v1/server/secrets";
import { Settings } from "./contract.ts";
import { alertsPlugin } from "./plugin.ts";

/** One row, `id` `""`. */
export const Config = alertsPlugin.table("config", {
	version: 1,
	columns: {
		id: str(),
		settings: json(Settings, { version: 1 }),
		publicKey: str(),
		/** The private key, sealed. */
		key: json(Sealed, { version: 1 }),
	},
	key: ["id"],
});

export const Phones = alertsPlugin.table("phones", {
	version: 1,
	columns: {
		id: str(),
		label: str(),
		/** SHA-256 of the push address. */
		endpoint: str(),
		origin: str(),
		/** The push address and its keys, sealed. */
		device: json(Sealed, { version: 1 }),
		addedAt: int(),
	},
	key: ["id"],
});

export const Waiting = alertsPlugin.table("waiting", {
	version: 1,
	columns: {
		key: str(),
		kind: str(),
		session: str(),
		place: str(),
		since: int(),
		/** `1`: sent, and kept so that a request still open isn't sent again. */
		sent: int(),
	},
	key: ["key"],
});

export const Log = alertsPlugin.table("log", {
	version: 1,
	columns: { id: str(), at: int(), title: str(), body: str(), phone: str(), problem: str() },
	key: ["id"],
});
