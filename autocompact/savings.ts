// What compacting an idle conversation saves, at the prices of its model.
//
// From pi-compaction by Armin Ronacher (MIT, `LICENSE`).
//
// Left alone, the conversation's next message writes all of it to the prompt cache again, if there is a next message.
// Compacted while it is in the cache, the summary reads it from there, and the next message writes only the summary and
// what was kept.

import { type Api, calculateCost, type Model } from "@earendil-works/pi-roam/v1/worker";

/** How often an idle conversation is taken to go on. */
const GOES_ON = 0.5;
/** What a summary takes to write, with the thinking before it. */
const SUMMARY_TOKENS = 8_000;
/** What stays beside the summary: the last messages, the system prompt, and the tools. */
const KEPT_TOKENS = 30_000;
/** The least a compaction has to save, in dollars: the price of the detail that a summary loses. */
const LEAST_SAVING = 0.5;

/** Whether compacting a conversation of `tokens` tokens before its cache entry expires is expected to pay. */
export function pays(model: Model<Api>, tokens: number): boolean {
	return expectedSaving(model, tokens) >= LEAST_SAVING;
}

/** What compacting a conversation of `tokens` tokens is expected to save, in dollars; below 0 when it costs more. */
export function expectedSaving(model: Model<Api>, tokens: number): number {
	const written = (size: number) => price(model, model.cost.cacheWrite > 0 ? { cacheWrite: size } : { input: size });
	const compaction = price(model, { cacheRead: tokens, output: SUMMARY_TOKENS });
	return GOES_ON * (written(tokens) - written(Math.min(tokens, KEPT_TOKENS + SUMMARY_TOKENS))) - compaction;
}

type Tokens = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };

function price(model: Model<Api>, tokens: Tokens): number {
	const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
	return calculateCost(model, { ...none, ...tokens, cost: { ...none, total: 0 } }).total;
}
