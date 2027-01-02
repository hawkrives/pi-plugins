// Autocompact's contract: the place-scoped defaults thing (global in Pi, or per-workspace) and its home singleton.

import {
	bool,
	editor,
	type IdOf,
	int,
	lit,
	map,
	method,
	nul,
	obj,
	opt,
	Server,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { autocompactPlugin } from "./plugin.ts";
import { MIN_WINDOW_TOKENS } from "./policy.ts";

export { messages };

export const WindowOrAuto = union([int({ min: MIN_WINDOW_TOKENS }), lit("auto")]);

const RULE = {
	enabled: opt(bool()),
	window: opt(WindowOrAuto),
	keepRecentTokens: opt(int({ min: 0 })),
	backgroundTokens: opt(int({ min: 0 })),
};

export const AutocompactRuleSchema = obj(RULE);

export const AutocompactDefaultsSchema = obj({
	...RULE,
	modelOverrides: opt(map(AutocompactRuleSchema)),
});

const AutocompactDefaultsKindV1 = autocompactPlugin.thing("defaults", {
	version: 1,
	state: {
		defaults: AutocompactDefaultsSchema,
	},
	methods: {
		setDefaults: method(AutocompactDefaultsSchema),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "all", gives: ["defaults"], atLeast: viewer },
		configure: {
			label: messages.message("tickConfigure"),
			for: "all",
			gives: ["read", "setDefaults"],
			atLeast: editor,
		},
	},
	seed: { name: "Autocompact", input: {} },
});

/** Whether a large conversation that nobody continues is compacted before its prompt cache entry expires. */
export const IdleSchema = obj({ compact: bool() });

/** Version 2: `idle`. */
export const AutocompactDefaultsKind = AutocompactDefaultsKindV1.evolve((e) =>
	e
		.addState("idle", IdleSchema)
		.addMethod("setIdle", IdleSchema, nul())
		.changeTick("read", { gives: ["defaults", "idle"] })
		.changeTick("configure", { gives: ["read", "setDefaults", "setIdle"] }),
);

export type AutocompactDefaultsId = IdOf<typeof AutocompactDefaultsKind>;

/** The global Autocompact defaults thing in Pi's workspace, created on demand. */
export const AutocompactHome = autocompactPlugin.remote("home", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		defaults: str(),
	},
	methods: {},
});
