// The quota board (one per Pi, holding both sign-ins) and the object that tells an owner's page where it is.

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
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { messages } from "./messages.ts";
import { quotaPlugin } from "./plugin.ts";

export { messages };

export const Service = oneOf("claude", "copilot");
export type Service = Static<typeof Service>;

/** One limit: the share used in percent (`null`: unlimited), a count such as "12 / 300", when it resets (ms). */
export const Limit = obj({
	name: str({ max: 80 }),
	used: union([num(), nul()]),
	detail: str({ max: 80 }),
	resetsAt: union([int(), nul()]),
});
export type Limit = Static<typeof Limit>;

export const Account = obj({
	signedIn: bool(),
	plan: str({ max: 80 }),
	limits: arr(Limit, { max: 30 }),
	/** When the limits were last read (ms; 0: never). */
	checkedAt: int(),
	problem: oneOf("", "signInAgain", "unreachable", "unexpected"),
});
export type Account = Static<typeof Account>;

export const Report = obj({ claude: Account, copilot: Account });
export type Report = Static<typeof Report>;

export const BoardView = quotaPlugin.view("board");
export const QuotaApp = quotaPlugin.view("app");

export const BoardKind = quotaPlugin.thing("board", {
	version: 1,
	state: { report: Report },
	methods: {
		/** Keeps the caller's finished sign-in for `service` and reads its limits. */
		signIn: method(obj({ service: Service, attempt: AttemptId })),
		signOut: method(obj({ service: Service })),
		refresh: method(),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["report"], atLeast: admin },
		manage: {
			label: messages.message("tickManage"),
			for: "people",
			gives: ["read", "signIn", "signOut", "refresh"],
			atLeast: admin,
		},
	},
	seed: { name: "Quota", input: {} },
});

/** Owners only: the board's id (`""` until it is made). */
export const QuotaHome = quotaPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { board: str() },
	methods: {},
});
