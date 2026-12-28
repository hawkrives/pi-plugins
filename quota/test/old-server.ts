// The board as quota 0.1.1 stored it, before OpenRouter: what `migration.test.ts` writes an old store with.

import { defineFacet, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type Account, BoardKindV1, Report } from "../contract.ts";
import { quotaPlugin } from "../plugin.ts";

const SIGNED_OUT = { signedIn: false, plan: "", limits: [], checkedAt: 0, problem: "" } as const;
const empty = { claude: { ...SIGNED_OUT, limits: [] }, copilot: { ...SIGNED_OUT, limits: [] } };

const ReportValue = quotaPlugin.thingValue(BoardKindV1, "report", { version: 1, schema: Report, empty });
const Tokens = quotaPlugin.thingValue(BoardKindV1, "tokens", {
	version: 1,
	schema: obj({ claude: str(), copilot: str() }),
	empty: { claude: "", copilot: "" },
});

export const OLD: Static<typeof Account> = {
	signedIn: true,
	plan: "Individual",
	limits: [{ name: "Premium requests", used: 10, detail: "30 / 300", resetsAt: null }],
	checkedAt: 1000,
	problem: "",
};

export default defineFacet((host) => {
	thingServer(host, BoardKindV1, {
		values: [ReportValue, Tokens],
		implement: ({ thing, self }) => {
			const report = ReportValue.at(self, thing);
			return {
				report: () => report.value,
				signIn: async () => null,
				signOut: async () => null,
				// Stands in for a read: writes what 0.1.1 would have.
				refresh: async (ctx) => {
					await report.update((now) => ({ ...now, copilot: OLD }), ctx);
					return null;
				},
			};
		},
	});
});
