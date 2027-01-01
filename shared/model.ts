// One request to the chosen model, through the person's model provider: no tools, one system prompt and one input.
// The way of calling a provider from server code follows rcarmo.dream (rcarmo/pi-roam-plugins, MIT).

import {
	type Api,
	type Context,
	type Ctx,
	type KindName,
	lit,
	method,
	obj,
	type PiRoamPrincipal,
	PluginError,
	plugin,
	Server,
	str,
	type TableItem,
	union,
	unknown,
	until,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	ModelId,
	type ModelProvider,
	ProviderId,
	type ProviderTypeId,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import {
	calculateCost,
	clampThinkingLevel,
	contentText,
	type InterfaceHolder,
	loadProvider,
	type Model,
	mergeHeaders,
	normalizeContext,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import type { ModelDefinitionSource } from "@earendil-works/pi-roam/v1/server/providers";

/** The providers plugin's definitions with their revisions, which a configured provider's requests are bound to. */
const WorkerDefinitions = plugin("pi.providers").remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});

/** The built-in provider whose request code speaks each API, for one with no code of its own. */
const BY_API: Readonly<Record<string, string>> = {
	"openai-completions": "groq",
	"openai-responses": "openai",
	"anthropic-messages": "anthropic",
	"google-generative-ai": "google",
	"mistral-conversations": "mistral",
};

const MAX_TOKENS = 16_000;
const TIMEOUT_MS = 5 * 60_000;
const LOAD_MS = 30_000;

export type Providers = {
	readonly definitions: () => ReadonlyMap<KindName, TableItem<ModelDefinitionSource>>;
	readonly hold: InterfaceHolder<typeof ModelProvider>;
};

async function providerFor(kind: KindName, api: string) {
	if (kind === "pi.radius.models") return loadProvider("radius");
	if (kind.startsWith("pi.providers.") && kind !== "pi.providers.compatible") {
		const own = await loadProvider(kind.slice("pi.providers.".length) as ProviderTypeId);
		if (own !== undefined && (own.chatApis === undefined || own.chatApis.includes(api as Api))) return own;
	}
	const other = BY_API[api];
	return other === undefined ? undefined : loadProvider(other);
}

/**
 * The model's definition as a session's agents get it. Pi answers this only for a session, so it is asked for the
 * sessions being read, until one may use the model.
 */
async function boundTo(choice: ModelChoice, sessions: readonly WorkspaceId[], ctx: Ctx<PiRoamPrincipal>) {
	for (const workspace of sessions) {
		// With no worker running, nothing holds the session's models: they are held here until they have loaded.
		const models = await ctx.get(SessionModels, { workspace, agents: "own" });
		const definitions = await ctx.get(WorkerDefinitions, { workspace });
		try {
			const loaded = withAbortSignal(AbortSignal.timeout(LOAD_MS), ctx);
			await until(models.complete, (complete) => complete, loaded);
			return await definitions.definition?.({ provider: choice.provider, model: choice.model }, ctx);
		} catch (error) {
			if (!(error instanceof PluginError) || error.code !== "pi.providers.not-offered") throw error;
		} finally {
			definitions.release();
			models.release();
		}
	}
	return undefined;
}

/** What one request took: tokens in and out, and its price in dollars. */
export type Usage = { readonly input: number; readonly output: number; readonly cost: number };

export type Answer = { readonly text: string; readonly usage: Usage };

export async function askModel(
	providers: Providers,
	choice: ModelChoice,
	system: string,
	input: string,
	sessions: readonly WorkspaceId[],
	context: Context,
	onUsage: (usage: Usage) => void,
	timeoutMs = TIMEOUT_MS,
): Promise<Answer> {
	const ctx = context as Ctx<PiRoamPrincipal>;
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const kind = await things.kindOf({ thing: choice.provider }, ctx);
	if (!kind) throw new Error("The chosen model's provider is gone.");
	const found = await providers.definitions().get(kind)?.value.definition(choice.provider, choice.model, ctx);
	if (typeof found !== "object" || found === null) throw new Error("The chosen model isn't offered any more.");
	const model = found as unknown as Model<Api>;

	const held = await providers.hold({ workspace: pi, thing: choice.provider }, ctx);
	let auth: Awaited<ReturnType<NonNullable<typeof held.authorize>>>;
	let headers = model.headers;
	try {
		if (held.authorize === undefined) throw new Error("The chosen model's provider can't be used here.");
		try {
			auth = await held.authorize({}, ctx);
		} catch (error) {
			// A provider with its own configuration binds each request to the model's definition.
			if (!(error instanceof PluginError) || error.code !== "pi.providers.needs-model") throw error;
			const bound = await boundTo(choice, sessions, ctx);
			if (bound?.kind !== "bound")
				throw new Error("No open session that could be asked through may use the chosen model.");
			headers = (bound.definition as { headers?: Record<string, string> }).headers;
			auth = await held.authorize({ model: choice.model, revision: bound.revision }, ctx);
		}
	} finally {
		held.release();
	}

	const provider = await providerFor(kind, model.api);
	if (provider === undefined) throw new Error(`A model of the API ${model.api} can't be called here.`);
	const sent: Model<Api> = { ...model, baseUrl: auth.auth.baseUrl ?? model.baseUrl, provider: provider.id };
	const merged = mergeHeaders(headers, auth.auth.headers);
	const thinking = model.reasoning && choice.thinking !== "off" ? clampThinkingLevel(model, choice.thinking) : "off";
	const result = await provider
		.streamSimple(
			sent,
			normalizeContext({
				systemPrompt: system,
				messages: [{ role: "user", content: input, timestamp: Date.now() }],
			}),
			{
				...(auth.auth.apiKey === undefined ? {} : { apiKey: auth.auth.apiKey }),
				...(merged === undefined ? {} : { headers: merged }),
				...(auth.env === undefined ? {} : { env: auth.env }),
				...(thinking === "off" ? {} : { reasoning: thinking }),
				maxTokens: Math.min(model.maxTokens || MAX_TOKENS, MAX_TOKENS),
				signal: AbortSignal.timeout(timeoutMs),
			},
		)
		.result();
	const cost = result.usage.cost.total > 0 ? result.usage.cost : calculateCost(sent, result.usage);
	const usage = {
		input: Math.round(result.usage.input + result.usage.cacheRead + result.usage.cacheWrite),
		output: Math.round(result.usage.output),
		cost: cost.total,
	};
	onUsage(usage);
	// The provider's words may name the address and the request: they stay out of what is kept.
	if (result.stopReason === "length") throw new Error("The model's answer was cut off.");
	if (result.stopReason !== "stop") throw new Error("The model's provider refused or failed the request.");
	return { text: contentText(result.content), usage };
}
