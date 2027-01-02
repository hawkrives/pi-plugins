// The summary of a compaction: Durable's `beforeCompact` hook, which asks the conversation's own model for Claude Code's
// nine sections. Without a summary from here, Durable writes its own.

import { BACKGROUND_CONTEXT, type Context, reportError } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	CompactionTask,
	type ConversationId,
	type Extension,
	type Harness,
	type HookApi,
	hook,
	type Message,
	recordUsage,
} from "@earendil-works/pi-roam/v1/worker";
import { buildClaudeCodeCompactPrompt, CLAUDE_CODE_COMPACT_SYSTEM_PROMPT, extractClaudeCodeSummary } from "./prompt.ts";

/** What the summary needs from the session's worker. */
export type SummaryHost = {
	/** The session's Durable harness; `undefined` while it isn't open. */
	harness(): Harness | undefined;
};

/** What a compaction is about, as `beforeCompact` gets it. */
type Compaction = { readonly messages: readonly Message[]; readonly instructions?: string };

/** The hooks that write a compaction's summary. */
export function summaryHooks(host: SummaryHost): NonNullable<Extension["hooks"]> {
	return [
		hook(CompactionTask, {
			beforeCompact: async (compaction, api, context) => {
				try {
					const summary = await summarize(host, compaction, api, context);
					return summary === undefined ? undefined : { kind: "summary", summary };
				} catch (error) {
					// Cancelled: Durable ends the compaction and writes no summary of its own.
					context.abortSignal?.throwIfAborted();
					reportError("autocompact: writing a summary", error, BACKGROUND_CONTEXT);
					return undefined;
				}
			},
		}),
	];
}

/** Asks for the summary in a request of its own, with the conversation as text. */
async function summarize(host: SummaryHost, compaction: Compaction, api: HookApi, context: Context) {
	const agent = await api.agent(context);
	const ref = agent.model;
	const model = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
	if (model === undefined) return undefined;
	const now = Date.now();
	const prompt = buildClaudeCodeCompactPrompt(compaction.messages, compaction.instructions);
	const answer = await api.models.completeSimple(
		model,
		{
			messages: [
				{ role: "system", content: CLAUDE_CODE_COMPACT_SYSTEM_PROMPT, timestamp: now },
				{ role: "user", content: [{ type: "text", text: prompt }], timestamp: now },
			],
		},
		{
			cacheRetention: "none",
			signal: context.abortSignal,
			...(agent.thinkingLevel === "off" ? {} : { reasoning: agent.thinkingLevel }),
		},
	);
	await recordSpend(host, api.conversationId, answer);
	return summaryIn(answer);
}

/** Adds what `answer` took to the conversation's usage, as Durable does for its own summaries. */
async function recordSpend(host: SummaryHost, conversation: ConversationId, answer: AssistantMessage): Promise<void> {
	const { provider, model, usage } = answer;
	await host
		.harness()
		?.commit((tx) => recordUsage(tx, conversation, "models", `${provider}/${model}`, usage), BACKGROUND_CONTEXT);
}

/** The summary in `answer`; throws when the model failed or was cut off. */
function summaryIn(answer: AssistantMessage): string | undefined {
	if (answer.stopReason !== "stop")
		throw new Error(answer.errorMessage ?? `the model ended with ${answer.stopReason}`);
	const text = answer.content
		.flatMap((block) => (block.type === "text" ? [block.text] : []))
		.join("\n")
		.trim();
	return extractClaudeCodeSummary(text);
}
