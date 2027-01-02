// The rules and the checking models, a value per Guardian. From Guardian by Howaboua (MIT, `LICENSE`).

import { defineFacet, obj, type Static } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ApprovalRequest, checkPattern, GuardianKind, NO_REVIEWERS, Reviewers, Rules } from "./contract.ts";
import { guardianPlugin } from "./plugin.ts";

const Config = obj({ rules: Rules, reviewers: Reviewers });
const NONE: Static<typeof Config> = { rules: [], reviewers: NO_REVIEWERS };
const ConfigValue = guardianPlugin.thingValue(GuardianKind, "config", { version: 1, schema: Config, empty: NONE });

export default defineFacet((host, self) => {
	serveRequestTypes(self, [ApprovalRequest]);
	thingServer(host, GuardianKind, {
		values: [ConfigValue],
		making: async ({ thing }, ctx) => {
			await ConfigValue.start(thing, NONE, ctx);
		},
		implement: ({ self: object, thing }) => {
			const config = ConfigValue.at(object, thing);
			return {
				rules: () => object.derive([config.value], ([value]) => value.rules),
				reviewers: () => object.derive([config.value], ([value]) => value.reviewers),
				setRules: async ({ rules }, ctx) => {
					for (const { pattern } of rules) checkPattern(pattern);
					await config.update((value) => ({ ...value, rules }), ctx);
					return null;
				},
				setReviewers: async ({ reviewers }, ctx) => {
					await config.update((value) => ({ ...value, reviewers }), ctx);
					return null;
				},
			};
		},
	});
});
