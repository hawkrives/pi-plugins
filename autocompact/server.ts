// The autocompact defaults on the server: one per-workspace or global defaults thing, and the global singleton in Pi.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner, OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AutocompactDefaultsKind, AutocompactDefaultsSchema, AutocompactHome, IdleSchema } from "./contract.ts";
import { autocompactPlugin } from "./plugin.ts";

const DefaultsValue = autocompactPlugin.thingValue(AutocompactDefaultsKind, "settings", {
	version: 1,
	schema: AutocompactDefaultsSchema,
	empty: {},
});

const IdleValue = autocompactPlugin.thingValue(AutocompactDefaultsKind, "idle", {
	version: 1,
	schema: IdleSchema,
	empty: { compact: false },
});

export default defineFacet((host) => {
	thingServer(host, AutocompactDefaultsKind, {
		values: [DefaultsValue, IdleValue],
		implement: ({ thing, self }) => {
			const defaults = DefaultsValue.at(self, thing);
			const idle = IdleValue.at(self, thing);
			return {
				defaults: () => defaults.value,
				idle: () => idle.value,
				setDefaults: async (next, ctx) => {
					await defaults.update(() => next, ctx);
					return null;
				},
				setIdle: async (next, ctx) => {
					await idle.update(() => next, ctx);
					return null;
				},
			};
		},
	});

	host.serve(
		AutocompactHome,
		(_params, _principal, _admitted, self) => ({
			defaults: self.get(OneThing, { kind: AutocompactDefaultsKind.name }).thing,
		}),
		{ admit: admitOwner },
	);
});
