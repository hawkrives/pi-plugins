// The summary of a compaction: Durable's `beforeCompact` hook, which asks the conversation's own model for Claude Code's
// nine sections. While the provider has the conversation in its prompt cache, the request for it repeats the
// conversation's last one and asks at its end; otherwise it has the conversation as text. Without a summary from here,
// Durable writes its own.
//
// Asking from the cache is from pi-compaction by Armin Ronacher (MIT, `LICENSE`).

import { isDeepStrictEqual } from "node:util";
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
import { appendToBody, type LastRequest, type LastRequests } from "./last-requests.ts";
import {
	buildClaudeCodeCompactPrompt,
	buildNextTurnCompactPrompt,
	CLAUDE_CODE_COMPACT_SYSTEM_PROMPT,
	extractClaudeCodeSummary,
} from "./prompt.ts";

/** What the summary needs from the session's worker. */
export type SummaryHost = {
	/** The session's Durable harness; `undefined` while it isn't open. */
	harness(): Harness | undefined;
	/** The conversations' last requests; their hooks are installed beside these. */
	readonly requests: Pick<LastRequests, "take">;
	/** Whether the compaction of `conversation` that starts now is only worth it with a summary from the cache. */
	onlyFromCache(conversation: ConversationId): boolean;
};

/** What a compaction is about, as `beforeCompact` gets it. */
type Compaction = { readonly messages: readonly Message[]; readonly instructions?: string };

/** The hooks that write a compaction's summary. */
export function summaryHooks(host: SummaryHost): NonNullable<Extension["hooks"]> {
	return [
		hook(CompactionTask, {
			beforeCompact: async (compaction, api, context) => {
				const last = host.requests.take(api.conversationId);
				const onlyFromCache = host.onlyFromCache(api.conversationId);
				const ways = [
					// The request that didn't fit the model's context doesn't fit it with a question added either.
					...(last === undefined || compaction.reason === "overflow"
						? []
						: [() => summarizeFromCache(host, last, compaction, api, context)]),
					...(onlyFromCache ? [] : [() => summarize(host, compaction, api, context)]),
				];
				for (const way of ways) {
					try {
						const summary = await way();
						if (summary !== undefined) return { kind: "summary", summary };
					} catch (error) {
						// Cancelled: Durable ends the compaction and writes no summary of its own.
						context.abortSignal?.throwIfAborted();
						reportError("autocompact: writing a summary", error, BACKGROUND_CONTEXT);
					}
				}
				return onlyFromCache ? { kind: "decline" } : undefined;
			},
		}),
	];
}

/**
 * Asks for the summary at the end of the conversation's last request, `undefined` when the conversation has changed since
 * in more than what came after it, or is on another model now.
 */
async function summarizeFromCache(
	host: SummaryHost,
	{ model, body, messages }: LastRequest,
	{ instructions }: Compaction,
	api: HookApi,
	context: Context,
) {
	const agent = await api.agent(context);
	if (agent.model?.provider !== model.provider || agent.model.modelId !== model.id) return undefined;
	if (appendToBody(model.api, body, body) === undefined) return undefined;
	const conversation = await host.harness()?.conversation(api.conversationId, context);
	const now = (await conversation?.context(context))?.messages ?? [];
	if (!messages.every((message, at) => isDeepStrictEqual(now[at], message))) return undefined;
	const answer = await api.models.completeSimple(
		model,
		{
			messages: [
				...now.slice(messages.length),
				{
					role: "user",
					content: [{ type: "text", text: buildNextTurnCompactPrompt(instructions) }],
					timestamp: Date.now(),
				},
			],
		},
		{
			signal: context.abortSignal,
			// Some models have the thinking level among the messages: the ones added have to say it as those before them do.
			...(agent.thinkingLevel === "off" ? {} : { reasoning: agent.thinkingLevel }),
			// The conversation's next request must not go on from this one.
			disableContinuation: true,
			onPayload: (added) => {
				const whole = appendToBody(model.api, body, added);
				if (whole === undefined) throw new Error("the request has no list of messages");
				return whole;
			},
		},
	);
	await recordSpend(host, api.conversationId, answer);
	if (answer.content.some(({ type }) => type === "toolCall")) throw new Error("the model called a tool instead");
	return summaryIn(answer);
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
