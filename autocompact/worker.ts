// The autocompact agent tools, workspace/global default syncing, and Claude Code compaction prompt hook.

import type { CompactionHooks, GenerationHooks } from "@earendil-works/pi-durable";
import {
	bool,
	type Ctx,
	defineFacet,
	forbidden,
	int,
	invalid,
	lit,
	nul,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	str,
	union,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	inEffectAt,
	type SessionObjects,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { AutocompactDefaultsKind } from "./contract.ts";
import {
	type AutocompactDefaults,
	applyCompactionChange,
	defaultsToCompactionSettings,
	formatTokens,
	parseAutocompactArg,
	resolveEffectivePolicy,
} from "./policy.ts";
import { buildClaudeCodeCompactPrompt, CLAUDE_CODE_COMPACT_SYSTEM_PROMPT, extractClaudeCodeSummary } from "./prompt.ts";

type Here = SessionObjects["here"];
type AgentObj = SessionObjects["agent"];

async function readDefaults(here: Here, ctx: Ctx<PiRoamPrincipal>): Promise<AutocompactDefaults | undefined> {
	const found = await inEffectAt(here, undefined, AutocompactDefaultsKind, ctx);
	const granted = found === undefined ? undefined : withTicks(found, "read");
	if (granted === undefined) return undefined;
	return await until(granted.defaults, () => true, ctx);
}

async function sessionAgent(here: Here, ctx: Ctx<PiRoamPrincipal>) {
	const found = await inEffectAt(here, undefined, AgentKind, ctx);
	if (found === undefined) throw forbidden("autocompact: session agent is not available");
	const granted = withTicks(found, "configure");
	if (granted === undefined) throw forbidden("autocompact: you cannot configure compaction for this session");
	return granted;
}

const PolicyOutput = obj({
	model: union([str(), nul()]),
	contextWindow: union([num(), nul()]),
	enabled: bool(),
	window: union([int(), nul()]),
	reserveTokens: int(),
	keepRecentTokens: int(),
	backgroundTokens: int(),
	blockingThreshold: union([int(), nul()]),
	backgroundThreshold: union([int(), nul()]),
	source: str(),
	blockingLabel: union([str(), nul()]),
	backgroundLabel: union([str(), nul()]),
});

const SetOutput = obj({
	applied: bool(),
	scope: str(),
	model: union([str(), nul()]),
	contextWindow: union([num(), nul()]),
	enabled: bool(),
	window: union([int(), nul()]),
	reserveTokens: int(),
	keepRecentTokens: int(),
	backgroundTokens: int(),
	blockingThreshold: union([int(), nul()]),
	backgroundThreshold: union([int(), nul()]),
	source: str(),
});

export default defineFacet((_host, self) => {
	let sessionObjs: { readonly here: Here; readonly agent: AgentObj } | undefined;

	// Sync workspace/global defaults onto a conversation if it has no explicit compaction setting yet,
	// and use Claude Code's 9-section structured summarization prompt in `beforeCompact`.
	thingHarness(self, AutocompactDefaultsKind, () => {
		const seeded = new Set<string>();
		const generationHandlers: Partial<GenerationHooks> = {
			beforeRequest: async (_request, api, context) => {
				if (sessionObjs === undefined) return undefined;
				const { here, agent: agentObj } = sessionObjs;
				const convKey = conversationKey(api.conversationId);
				if (seeded.has(convKey)) return undefined;
				seeded.add(convKey);
				await chord(async (ctx) => {
					const rows = (await until(agentObj.settings, () => true, ctx)).rows;
					const own = rows.find((row) => row.conversation === convKey);
					if (own?.compaction !== undefined) return;
					const defaults = await readDefaults(here, ctx).catch(() => undefined);
					if (defaults === undefined || Object.keys(defaults).length === 0) return;
					const agent = await api.agent(context);
					const activeKey =
						agent.model === undefined ? undefined : `${agent.model.provider}/${agent.model.modelId}`;
					const compaction = defaultsToCompactionSettings(
						defaults,
						(key) => {
							const slash = key.indexOf("/");
							if (slash === -1) return undefined;
							return api.models.getModel(key.slice(0, slash), key.slice(slash + 1))?.contextWindow;
						},
						activeKey,
					);
					if (Object.keys(compaction).length === 0) return;
					const agentThing = await sessionAgent(here, ctx).catch(() => undefined);
					await agentThing?.setCompaction({ conversation: convKey, compaction }, ctx).catch(() => undefined);
				}, context).catch(() => undefined);
				return undefined;
			},
		};
		const compactionHandlers: Partial<CompactionHooks> = {
			beforeCompact: async (compaction, api, context) => {
				const agent = await api.agent(context);
				const ref = agent.model;
				if (ref === undefined) return undefined;
				const model = api.models.getModel(ref.provider, ref.modelId);
				if (model === undefined) return undefined;
				const now = Date.now();
				const prompt = buildClaudeCodeCompactPrompt(compaction.messages, compaction.instructions);
				const result = await api.models
					.completeSimple(
						model,
						{
							messages: [
								{ role: "system", content: CLAUDE_CODE_COMPACT_SYSTEM_PROMPT, timestamp: now },
								{ role: "user", content: [{ type: "text", text: prompt }], timestamp: now },
							],
						},
						{
							cacheRetention: "none",
							...(agent.thinkingLevel === "off" ? {} : { reasoning: agent.thinkingLevel }),
						},
					)
					.catch(() => undefined);
				if (result === undefined || result.stopReason !== "stop") return undefined;
				const text = result.content
					.flatMap((block) => (block.type === "text" ? [block.text] : []))
					.join("\n")
					.trim();
				const summary = extractClaudeCodeSummary(text);
				return summary === undefined ? undefined : { kind: "summary", summary };
			},
		};
		return {
			hooks: [
				{ task: "pi.generation", handlers: generationHandlers },
				{ task: "pi.compaction", handlers: compactionHandlers },
			],
		};
	});

	thingTools(self, AutocompactDefaultsKind, {
		description: "Autocompact: inspect and adjust auto-compaction window and thresholds for this conversation.",
		tools: ({ here, agent }) => {
			sessionObjs = { here, agent };
			return [getTool(here, agent), setTool(here, agent)];
		},
	});
});

function getTool(here: Here, agentObj: AgentObj) {
	return defineTool({
		name: "get",
		description:
			"Returns the effective auto-compaction policy for this conversation: whether auto-compaction is enabled, " +
			"the active model's context window, the resolved auto-compact window, blocking and background thresholds, " +
			"keepRecentTokens, backgroundTokens, and where the active setting comes from.",
		parameters: obj({}),
		structuredOutputSchema: PolicyOutput,
		replay: "safe",
		execute: async (_args, api, context) => {
			const agent = await api.agent(context);
			const ref = agent.model;
			const model = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
			const modelKey = ref === undefined ? undefined : `${ref.provider}/${ref.modelId}`;
			const contextWindow = model?.contextWindow;
			const convKey = conversationKey(api.conversationId);
			const { defaults, conversation } = await chord(async (ctx) => {
				const rows = (await until(agentObj.settings, () => true, ctx)).rows;
				const own = rows.find((row) => row.conversation === convKey);
				return {
					defaults: await readDefaults(here, ctx),
					conversation: own?.compaction ?? agent.compaction,
				};
			}, context);
			const effective = resolveEffectivePolicy({
				contextWindow,
				modelKey,
				conversation,
				defaults,
			});
			return answered({
				model: modelKey ?? null,
				contextWindow: contextWindow ?? null,
				enabled: effective.enabled,
				window: effective.window ?? null,
				reserveTokens: effective.reserveTokens,
				keepRecentTokens: effective.keepRecentTokens,
				backgroundTokens: effective.backgroundTokens,
				blockingThreshold: effective.blockingThreshold ?? null,
				backgroundThreshold: effective.backgroundThreshold ?? null,
				source: effective.source,
				blockingLabel: effective.blockingThreshold === undefined ? null : formatTokens(effective.blockingThreshold),
				backgroundLabel:
					effective.backgroundThreshold === undefined ? null : formatTokens(effective.backgroundThreshold),
			});
		},
	});
}

function setTool(here: Here, agentObj: AgentObj) {
	return defineTool({
		name: "set",
		description:
			"Adjusts auto-compaction for this conversation (matching Claude Code's /autocompact). Pass `window` as " +
			'"auto" (model full window) or a token size >= 100k (e.g. "200k", "1m", or 200000), `enabled` (true/false), ' +
			"`keepRecentTokens`, or `backgroundTokens` (`0` disables background compaction). `scope` defaults to " +
			'"model" (applies to the current model only) or "conversation" (all models in this conversation).',
		parameters: obj({
			window: opt(union([lit("auto"), str(), int({ min: 100_000 })])),
			enabled: opt(bool()),
			keepRecentTokens: opt(int({ min: 0 })),
			backgroundTokens: opt(int({ min: 0 })),
			scope: opt(union([lit("model"), lit("conversation")])),
		}),
		structuredOutputSchema: SetOutput,
		execute: async (args, api, context) => {
			let parsedWindow: number | "auto" | undefined;
			let parsedEnabled = args.enabled;
			if (args.window !== undefined) {
				if (typeof args.window === "number") {
					if (args.window < 100_000) throw invalid("args", "autocompact: window must be at least 100,000 tokens");
					parsedWindow = args.window;
				} else {
					const parsed = parseAutocompactArg(args.window);
					if (parsed.kind === "error") throw invalid("args", parsed.message);
					if (parsed.kind === "auto") parsedWindow = "auto";
					else if (parsed.kind === "window") parsedWindow = parsed.tokens;
					else if (parsed.kind === "enabled") parsedEnabled = parsed.enabled;
				}
			}

			const agent = await api.agent(context);
			const ref = agent.model;
			const model = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
			const modelKey = ref === undefined ? undefined : `${ref.provider}/${ref.modelId}`;
			const contextWindow = model?.contextWindow;
			const scope = args.scope ?? (modelKey !== undefined ? "model" : "conversation");
			if (typeof parsedWindow === "number" && (contextWindow === undefined || contextWindow <= 0)) {
				throw invalid("args", "autocompact: current model's context window is unknown");
			}

			const convKey = conversationKey(api.conversationId);
			const updated = await chord(async (ctx) => {
				const rows = (await until(agentObj.settings, () => true, ctx)).rows;
				const own = rows.find((row) => row.conversation === convKey);
				const next = applyCompactionChange(own?.compaction ?? agent.compaction, {
					scope,
					modelKey,
					contextWindow,
					window: parsedWindow,
					enabled: parsedEnabled,
					keepRecentTokens: args.keepRecentTokens,
					backgroundTokens: args.backgroundTokens,
				});
				const agentThing = await sessionAgent(here, ctx);
				await agentThing.setCompaction({ conversation: convKey, compaction: next }, ctx);
				return next;
			}, context);

			const effective = resolveEffectivePolicy({
				contextWindow,
				modelKey,
				conversation: updated,
				defaults: undefined,
			});
			return answered({
				applied: true,
				scope,
				model: modelKey ?? null,
				contextWindow: contextWindow ?? null,
				enabled: effective.enabled,
				window: effective.window ?? null,
				reserveTokens: effective.reserveTokens,
				keepRecentTokens: effective.keepRecentTokens,
				backgroundTokens: effective.backgroundTokens,
				blockingThreshold: effective.blockingThreshold ?? null,
				backgroundThreshold: effective.backgroundThreshold ?? null,
				source: effective.source,
			});
		},
	});
}
