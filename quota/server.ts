// The board on the server: tokens in Secrets, the last numbers read in the report.

import {
	type Ctx,
	defineFacet,
	invalid,
	obj,
	type PiRoamPrincipal,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelProviderTypes } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type OAuth, readUsage } from "./accounts.ts";
import { type Account, BoardKind, QuotaHome, Report, type Service } from "./contract.ts";
import { FLOWS } from "./flows.ts";
import { quotaPlugin } from "./plugin.ts";
import { UsageError } from "./usage.ts";

const SIGNED_OUT: Account = { signedIn: false, plan: "", limits: [], checkedAt: 0, problem: "" };

const ReportValue = quotaPlugin.thingValue(BoardKind, "report", {
	version: 1,
	schema: Report,
	empty: { claude: SIGNED_OUT, copilot: SIGNED_OUT },
});

/** Each sign-in's token in Secrets (`""`: none). */
const Tokens = quotaPlugin.thingValue(BoardKind, "tokens", {
	version: 1,
	schema: obj({ claude: str(), copilot: str() }),
	empty: { claude: "", copilot: "" },
});

/** Changes run one at a time per board: a Claude refresh token works once. */
const queues = new Map<ThingId, Promise<unknown>>();
function queued(thing: ThingId, run: () => Promise<void>): Promise<null> {
	const next = (queues.get(thing) ?? Promise.resolve()).then(run, run);
	queues.set(
		thing,
		next.catch(() => undefined),
	);
	return next.then(() => null);
}

export default defineFacet((host) => {
	thingServer(host, BoardKind, {
		values: [ReportValue, Tokens],
		implement: ({ thing, caller, self }) => {
			const report = ReportValue.at(self, thing);
			const tokens = Tokens.at(self, thing);
			const providers = self.registry(ModelProviderTypes);
			const anthropic = () => {
				const type = [...providers.value.values()].find(({ value }) => value.providerType === "anthropic");
				if (type === undefined) throw new Error("quota: pi.providers has no Anthropic");
				return type.value.load();
			};

			const set = async (service: Service, account: Account, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
				await report.update((now) => ({ ...now, [service]: account }), ctx);
			};

			const read = async (service: Service, ctx: Ctx<PiRoamPrincipal>) => {
				const token = tokens.value.value[service];
				if (token === "") return;
				const before = report.value.value[service];
				try {
					const secrets = await ctx.get(Secrets, {});
					const bytes = await secrets.get({ thing, token }, ctx);
					const credential = JSON.parse(new TextDecoder().decode(bytes)) as OAuth;
					bytes.fill(0);
					const usage = await readUsage(
						service,
						credential,
						anthropic,
						async (next) => {
							await secrets.replace(
								{ thing, token, value: new TextEncoder().encode(JSON.stringify(next)) },
								ctx,
							);
						},
						ctx,
					);
					await set(service, { ...usage, signedIn: true, checkedAt: Date.now(), problem: "" }, ctx);
				} catch (error) {
					if (!(error instanceof UsageError)) throw error;
					await set(service, { ...before, problem: error.problem }, ctx);
				}
			};

			const forget = async (service: Service, ctx: Ctx<PiRoamPrincipal>) => {
				const token = tokens.value.value[service];
				if (token === "") return;
				await tokens.update((now) => ({ ...now, [service]: "" }), ctx);
				await (await ctx.get(Secrets, {})).remove({ thing, token }, ctx);
			};

			return {
				report: () => report.value,
				signIn: ({ service, attempt }, ctx) =>
					queued(thing, async () => {
						if (caller.kind !== "person") throw invalid("args", "quota: only a person signs in");
						const saved = await saveSignInCredential(
							{ person: caller.person, attempt, flow: FLOWS[service], thing, binding: "unbound" },
							(credential) => ({ value: credential, metadata: null }),
							ctx,
						);
						await forget(service, ctx);
						await tokens.update((now) => ({ ...now, [service]: saved.token }), ctx);
						await set(service, { ...SIGNED_OUT, signedIn: true }, ctx);
						await read(service, ctx);
					}),
				signOut: ({ service }, ctx) =>
					queued(thing, async () => {
						await forget(service, ctx);
						await set(service, SIGNED_OUT, ctx);
					}),
				refresh: (ctx) =>
					queued(thing, async () => {
						await read("claude", ctx);
						await read("copilot", ctx);
					}),
			};
		},
	});

	host.serve(
		QuotaHome,
		(_params, _principal, _admitted, self) => ({ board: self.get(OneThing, { kind: BoardKind.name }).thing }),
		{ admit: admitOwner },
	);
});
