// The quota board (one per Pi, holding the sign-ins and keys) and the object that tells an owner's page where it is.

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

export const Problem = oneOf("", "signInAgain", "unreachable", "unexpected");

export const Account = obj({
	signedIn: bool(),
	plan: str({ max: 80 }),
	limits: arr(Limit, { max: 30 }),
	/** When the limits were last read (ms; 0: never). */
	checkedAt: int(),
	problem: Problem,
});
export type Account = Static<typeof Account>;

export const Report = obj({ claude: Account, copilot: Account });
export type Report = Static<typeof Report>;

/** What the OpenRouter API key itself used, and its own limit; amounts in US dollars. */
export const KeyUse = obj({
	today: num(),
	week: num(),
	month: num(),
	limit: union([obj({ amount: num(), used: num(), resetsAt: union([int(), nul()]) }), nul()]),
	checkedAt: int(),
});
export type KeyUse = Static<typeof KeyUse>;

/** The account's credit left and what is left of its grants, in US dollars. */
export const Credit = obj({ left: num(), grants: union([num(), nul()]), checkedAt: int() });
export type Credit = Static<typeof Credit>;

/** OpenRouter, with up to two keys: the API key the person uses, and a management key that only reads the balance. */
export const OpenRouter = obj({
	apiKey: bool(),
	balanceKey: bool(),
	/** Of the API key; `null`: not read. */
	use: union([KeyUse, nul()]),
	useProblem: Problem,
	/** Read with the balance key, else the API key; `null`: not read. */
	credit: union([Credit, nul()]),
	creditProblem: Problem,
	/** That key isn't told the credit. */
	refused: bool(),
	/** Less credit than this is said to be low (0: never). */
	lowBelow: num(),
});
export type OpenRouter = Static<typeof OpenRouter>;

/** Why a pasted key wasn't kept (`""`: it was). `taken`: there is one of its kind already. */
export const Connected = oneOf("", "signInAgain", "unreachable", "unexpected", "taken");
export type Connected = Static<typeof Connected>;

export const QuotaApp = quotaPlugin.view("app");

/** The board before OpenRouter. */
export const BoardKindV1 = quotaPlugin.thing("board", {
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

export const BoardKind = BoardKindV1.evolve((e) =>
	e
		.addState("openrouter", OpenRouter)
		/** Keeps the caller's pasted key, filed by its kind, and reads with it. */
		.addMethod("connectOpenRouter", obj({ attempt: AttemptId }), Connected)
		/** Removes both keys. */
		.addMethod("disconnectOpenRouter", obj({}), nul())
		.addMethod("setLowCredit", obj({ dollars: num({ min: 0, max: 1_000_000 }) }), nul())
		.changeTick("read", { gives: ["report", "openrouter"] })
		.changeTick("manage", {
			gives: ["read", "signIn", "signOut", "refresh", "connectOpenRouter", "disconnectOpenRouter", "setLowCredit"],
		}),
);

/** Owners only: the board's id (`""` until it is made). */
export const QuotaHome = quotaPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { board: str() },
	methods: {},
});
