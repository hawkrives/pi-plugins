// The last request of each conversation, for as long as the provider has its prompt in the cache. A summary that repeats
// the request reads the conversation from the cache, for a small part of what sending it again costs.
//
// From pi-compaction by Armin Ronacher (MIT, `LICENSE`).
//
// Nothing of it is stored: after a reload or a restart of the worker, a conversation's next request is the first known.

import { isDeepStrictEqual } from "node:util";
import {
	type Api,
	CACHE_WARMING_MAX_IDLE_AGE_MS,
	type ConversationId,
	type Extension,
	evaluateCacheWarming,
	GenerationTask,
	getCacheWarmingDelayMs,
	getPromptCacheTtlMs,
	type Harness,
	hook,
	isCacheWarmingReplayable,
	type Message,
	type Model,
} from "@earendil-works/pi-roam/v1/worker";

/** A model provider's prompt cache settings: how long an entry lives, and whether Pi refreshes it. */
export type PromptCache = { readonly retention: "short" | "long"; readonly warm: boolean };

/** What the requests need from the session's worker. */
export type RequestsHost = {
	/** The session's Durable harness; `undefined` while it isn't open. */
	harness(): Harness | undefined;
	/** The prompt cache settings of model provider `provider`, as they are now. */
	promptCache(provider: string): PromptCache;
	now(): number;
};

/** A request that was answered. */
export type LastRequest = {
	readonly model: Model<Api>;
	/** What was sent, in the format of the model's API. */
	readonly body: unknown;
	/** The messages of the conversation it was made of. */
	readonly messages: readonly Message[];
	/** The size of the conversation with the answer. */
	readonly tokens: number;
	readonly sentAt: number;
	readonly harness: Harness;
};

/** A request on its way: known up to where it got. */
type Pending = {
	readonly messages: readonly Message[];
	readonly sent?: Pick<LastRequest, "model" | "body" | "sentAt">;
};

/** A summary is asked from the cache until this long before the entry expires: it has to get there in time. */
const MARGIN_MS = 20_000;

/** OpenAI names no lifetime for its entries, and keeps them for at least about this long. */
const UNNAMED_LIFETIME_MS = 5 * 60_000;

export class LastRequests {
	readonly #host: RequestsHost;
	readonly #pending = new Map<ConversationId, Pending>();
	readonly #last = new Map<ConversationId, LastRequest & { readonly forget: ReturnType<typeof setTimeout> }>();
	readonly hooks: NonNullable<Extension["hooks"]>;

	constructor(host: RequestsHost) {
		this.#host = host;
		this.hooks = [
			hook(GenerationTask, {
				beforeRequest: ({ messages }, { conversationId }) => {
					this.#forget(conversationId);
					this.#pending.set(conversationId, { messages });
					return undefined;
				},
				beforeProviderRequest: ({ model, payload }, { conversationId }) => {
					const pending = this.#pending.get(conversationId);
					const sent = { model, body: payload, sentAt: this.#host.now() };
					if (pending !== undefined) this.#pending.set(conversationId, { ...pending, sent });
					return undefined;
				},
				afterResponse: ({ stopReason, usage }, { conversationId }) => {
					const pending = this.#pending.get(conversationId);
					this.#pending.delete(conversationId);
					const harness = this.#host.harness();
					if (pending?.sent === undefined || harness === undefined) return;
					if (stopReason === "error" || stopReason === "aborted") return;
					const tokens = usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
					this.#keep(conversationId, { ...pending.sent, messages: pending.messages, tokens, harness });
				},
			}),
		];
	}

	/** The last request of `conversation` if its prompt is still in the cache, and until when a summary can be asked from it. */
	warm(conversation: ConversationId): { readonly last: LastRequest; readonly until: number } | undefined {
		const last = this.#last.get(conversation);
		if (last === undefined || last.harness !== this.#host.harness()) return undefined;
		const until = this.#expiry(last) - MARGIN_MS;
		return this.#host.now() < until ? { last, until } : undefined;
	}

	/**
	 * The last request of `conversation` if its prompt is still in the cache, which is then forgotten: a compaction
	 * replaces the conversation it was made of, and ends Pi's refreshes of the cache.
	 */
	take(conversation: ConversationId): LastRequest | undefined {
		const warm = this.warm(conversation);
		this.#forget(conversation);
		return warm?.last;
	}

	close(): void {
		for (const conversation of [...this.#last.keys()]) this.#forget(conversation);
		this.#pending.clear();
	}

	#keep(conversation: ConversationId, last: LastRequest): void {
		const forget = setTimeout(() => this.#forget(conversation), Math.max(0, this.#expiry(last) - this.#host.now()));
		this.#last.set(conversation, { ...last, forget });
	}

	#forget(conversation: ConversationId): void {
		clearTimeout(this.#last.get(conversation)?.forget);
		this.#last.delete(conversation);
	}

	#expiry({ model, tokens, sentAt }: LastRequest): number {
		return cacheExpiry(model, this.#host.promptCache(model.provider), tokens, sentAt);
	}
}

/**
 * When the cache entry of a request of `tokens` tokens, sent at `sentAt`, expires if nothing follows it. With `warm`, Pi
 * refreshes it for half an hour, unless that costs more than it saves. Pi tells nobody when it does, so this repeats its
 * schedule (`cache-warming.ts` of its providers plugin).
 */
export function cacheExpiry(model: Model<Api>, cache: PromptCache, tokens: number, sentAt: number): number {
	const lifetime = getPromptCacheTtlMs(model, { cacheRetention: cache.retention });
	if (lifetime === undefined) return sentAt + UNNAMED_LIFETIME_MS;
	const delay = getCacheWarmingDelayMs(lifetime);
	const refreshed =
		cache.warm &&
		delay !== undefined &&
		// A model whose thinking has a token budget can't be refreshed while it thinks; whether it did isn't known here.
		isCacheWarmingReplayable(model, { reasoning: "high" }) &&
		evaluateCacheWarming(model, tokens, "idle").action === "warm";
	const refreshes = refreshed ? Math.floor(CACHE_WARMING_MAX_IDLE_AGE_MS / delay) : 0;
	return sentAt + refreshes * (delay ?? 0) + lifetime;
}

/** Where a request of each API has the messages. */
const MESSAGES: Partial<Record<Api, string>> = {
	"anthropic-messages": "messages",
	"openai-completions": "messages",
	"openai-responses": "input",
	"azure-openai-responses": "input",
	"openai-codex-responses": "input",
	"google-generative-ai": "contents",
	"google-vertex": "contents",
};

/**
 * The request `sent` with the messages of the request `added` after its own, and nothing else changed: any other change
 * makes the provider miss its cache. `undefined` for an API or a request whose messages aren't known.
 */
export function appendToBody(api: Api, sent: unknown, added: unknown): unknown {
	const field = MESSAGES[api];
	if (field === undefined || !isRecord(sent) || !isRecord(added)) return undefined;
	const [before, after] = [sent[field], added[field]];
	if (!Array.isArray(before) || !Array.isArray(after)) return undefined;
	return { ...sent, [field]: [...before, ...(api === "anthropic-messages" ? anthropicTail(before, after) : after)] };
}

/**
 * The messages `after` as they follow `before`. Some models have the thinking level in a message before each answer: the
 * first of `after` may say again what `before` ends with.
 */
function anthropicTail(before: readonly unknown[], after: readonly unknown[]): readonly unknown[] {
	const [first] = after;
	const repeated = isRecord(first) && first.role === "system" && isDeepStrictEqual(first, before.at(-1));
	return (repeated ? after.slice(1) : after).map(unmarked);
}

/** An Anthropic message without cache markers: a request may have four, and the ones of `sent` are those to read from. */
function unmarked(message: unknown): unknown {
	if (!isRecord(message) || !Array.isArray(message.content)) return message;
	const content = message.content.map((block: unknown) => {
		if (!isRecord(block)) return block;
		const { cache_control: _, ...rest } = block;
		return rest;
	});
	return { ...message, content };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
