// What the page, the server and a session's worker say to each other.

import { arr, bool, int, method, obj, oneOf, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { alertsPlugin } from "./plugin.ts";

export { messages };

export const AlertsApp = alertsPlugin.view("app");

/** A time of day, `HH:MM`. */
const Clock = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });

export const Settings = obj({
	requests: bool(),
	failures: bool(),
	longRuns: bool(),
	longMinutes: int({ min: 1, max: 1440 }),
	delaySeconds: int({ min: 0, max: 3600 }),
	names: bool(),
	quiet: obj({ on: bool(), from: Clock, to: Clock, zone: str({ max: 80 }) }),
});
export type Settings = Static<typeof Settings>;

export const DEFAULTS: Settings = {
	requests: true,
	failures: true,
	longRuns: false,
	longMinutes: 5,
	delaySeconds: 30,
	names: true,
	quiet: { on: false, from: "22:00", to: "07:00", zone: "UTC" },
};

/** A connected device. `endpoint` is the SHA-256 of its push address, by which its own page knows it. */
export const Phone = obj({ id: str(), label: str(), endpoint: str(), addedAt: int() });
export type Phone = Static<typeof Phone>;

/** One send to one device: the words it got, and `""`, `"gone"` or why it failed. */
export const Sent = obj({ id: str(), at: int(), title: str(), body: str(), phone: str(), problem: str() });
export type Sent = Static<typeof Sent>;

export const View = obj({ publicKey: str(), settings: Settings, phones: arr(Phone), log: arr(Sent) });
export type View = Static<typeof View>;

export const Device = obj({
	endpoint: str({ max: 2000 }),
	p256dh: str({ max: 200 }),
	auth: str({ max: 100 }),
	origin: str({ max: 500 }),
	label: str({ max: 80 }),
});
export type Device = Static<typeof Device>;

export const Alerts = alertsPlugin.remote("alerts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { view: View },
	methods: {
		connect: method(Device),
		remove: method(obj({ phone: str() })),
		configure: method(Settings),
		test: method(),
		/** The caller's page shows `session` and they touched it lately. */
		looking: method(obj({ session: SessionId })),
	},
});

/** A session's worker telling the server that its main run ended. */
export const AlertsRuns = alertsPlugin.remote("runs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: { ended: method(obj({ outcome: oneOf("failed", "finished"), ms: int({ min: 0 }) })) },
});
