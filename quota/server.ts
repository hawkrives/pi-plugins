// The board on the server: tokens and keys in Secrets, the last numbers read in its values.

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
import { type Account, BoardKind, type Connected, OpenRouter, QuotaHome, Report, type Service } from "./contract.ts";
import { FLOWS } from "./flows.ts";
import { readCredits, readKey } from "./openrouter.ts";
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

const NOT_CONNECTED: OpenRouter = {
	apiKey: false,
	balanceKey: false,
	use: null,
	useProblem: "",
	credit: null,
	creditProblem: "",
	refused: false,
	lowBelow: 5,
};

const OpenRouterValue = quotaPlugin.thingValue(BoardKind, "openrouter", {
	version: 1,
	schema: OpenRouter,
	empty: NOT_CONNECTED,
});

/** OpenRouter's keys in Secrets (`""`: none). */
const Keys = quotaPlugin.thingValue(BoardKind, "openrouter-keys", {
	version: 1,
	schema: obj({ api: str(), balance: str() }),
	empty: { api: "", balance: "" },
});

/** Changes run one at a time per board: a Claude refresh token works once. */
const queues = new Map<ThingId, Promise<unknown>>();
function queued<T>(thing: ThingId, run: () => Promise<T>): Promise<T> {
	const next = (queues.get(thing) ?? Promise.resolve()).then(run, run);
	queues.set(
		thing,
		next.catch(() => undefined),
	);
	return next;
}

export default defineFacet((host) => {
	thingServer(host, BoardKind, {
		values: [ReportValue, Tokens, OpenRouterValue, Keys],
		implement: ({ thing, caller, self }) => {
			const report = ReportValue.at(self, thing);
			const tokens = Tokens.at(self, thing);
			const openrouter = OpenRouterValue.at(self, thing);
			const keys = Keys.at(self, thing);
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

			const keyAt = async (token: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const bytes = await (await ctx.get(Secrets, {})).get({ thing, token }, ctx);
				const { key } = JSON.parse(new TextDecoder().decode(bytes)) as { key: string };
				bytes.fill(0);
				return key;
			};

			const change = async (fields: Partial<OpenRouter>, ctx: Ctx<PiRoamPrincipal>) => {
				await openrouter.update((now) => ({ ...now, ...fields }), ctx);
			};

			/** The API key's use, and the credit with the balance key, else the API key. A failure keeps the old numbers. */
			const readOpenRouter = async (ctx: Ctx<PiRoamPrincipal>) => {
				const { api, balance } = keys.value.value;
				const problemOf = (error: unknown) => {
					if (!(error instanceof UsageError)) throw error;
					return error.problem;
				};
				if (api !== "") {
					try {
						const { management: _, ...use } = await readKey(await keyAt(api, ctx));
						await change({ use: { ...use, checkedAt: Date.now() }, useProblem: "" }, ctx);
					} catch (error) {
						await change({ useProblem: problemOf(error) }, ctx);
					}
				}
				const token = balance || api;
				if (token === "") return;
				try {
					const credits = await readCredits(await keyAt(token, ctx));
					const credit = credits === undefined ? null : { ...credits, checkedAt: Date.now() };
					await change({ credit, refused: credits === undefined, creditProblem: "" }, ctx);
				} catch (error) {
					await change({ creditProblem: problemOf(error) }, ctx);
				}
			};

			return {
				report: () => report.value,
				openrouter: () => openrouter.value,
				connectOpenRouter: ({ attempt }, ctx) =>
					queued(thing, async (): Promise<Connected> => {
						if (caller.kind !== "person") throw invalid("args", "quota: only a person adds a key");
						let refused: Connected = "";
						let kind: "api" | "balance" = "api";
						try {
							const saved = await saveSignInCredential(
								{ person: caller.person, attempt, flow: FLOWS.openrouter, thing, binding: "unbound" },
								// Asked before it is stored: a key OpenRouter refuses isn't kept.
								async (credential) => {
									const key = (credential as { key?: unknown }).key;
									if (typeof key !== "string" || key.trim() === "") throw new UsageError("signInAgain");
									kind = (await readKey(key.trim())).management ? "balance" : "api";
									if (keys.value.value[kind] !== "") {
										refused = "taken";
										throw new Error("quota: a key of this kind is connected");
									}
									return { value: { key: key.trim() }, metadata: null };
								},
								ctx,
							);
							await keys.update((now) => ({ ...now, [kind]: saved.token }), ctx);
						} catch (error) {
							if (refused !== "") return refused;
							if (error instanceof UsageError) return error.problem;
							throw error;
						}
						const connected = kind === "api" ? { apiKey: true } : { balanceKey: true };
						// The credit is read anew: with another key it may be told.
						await change({ ...connected, refused: false, creditProblem: "" }, ctx);
						await readOpenRouter(ctx);
						return "";
					}),
				disconnectOpenRouter: (_args, ctx) =>
					queued(thing, async () => {
						const { api, balance } = keys.value.value;
						await keys.update(() => ({ api: "", balance: "" }), ctx);
						const secrets = await ctx.get(Secrets, {});
						for (const token of [api, balance]) if (token !== "") await secrets.remove({ thing, token }, ctx);
						await openrouter.update((now) => ({ ...NOT_CONNECTED, lowBelow: now.lowBelow }), ctx);
						return null;
					}),
				setLowCredit: async ({ dollars }, ctx) => {
					await change({ lowBelow: dollars }, ctx);
					return null;
				},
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
						return null;
					}),
				signOut: ({ service }, ctx) =>
					queued(thing, async () => {
						await forget(service, ctx);
						await set(service, SIGNED_OUT, ctx);
						return null;
					}),
				refresh: (ctx) =>
					queued(thing, async () => {
						await read("claude", ctx);
						await read("copilot", ctx);
						await readOpenRouter(ctx);
						return null;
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
