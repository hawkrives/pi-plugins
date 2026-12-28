// The autocompact defaults on the server: one per-workspace or global defaults thing, and the global singleton in Pi.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner, OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AutocompactDefaultsKind, AutocompactDefaultsSchema, AutocompactHome } from "./contract.ts";
import { autocompactPlugin } from "./plugin.ts";

const DefaultsValue = autocompactPlugin.thingValue(AutocompactDefaultsKind, "settings", {
	version: 1,
	schema: AutocompactDefaultsSchema,
	empty: {},
});

export default defineFacet((host) => {
	thingServer(host, AutocompactDefaultsKind, {
		values: [DefaultsValue],
		implement: ({ thing, self }) => {
			const defaults = DefaultsValue.at(self, thing);
			return {
				defaults: () => defaults.value,
				setDefaults: async (next, ctx) => {
					await defaults.update(() => next, ctx);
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
