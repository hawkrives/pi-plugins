// Compacts a large conversation that nobody continues, shortly before the provider forgets it: the summary is then read
// from the prompt cache, and the next message doesn't pay for the whole conversation again. Only where a person turned it
// on, and only when it pays (`savings.ts`).
//
// From pi-compaction by Armin Ronacher (MIT, `LICENSE`).
//
// The countdown starts when a run ends, and ends with the conversation's next request or compaction. It keeps the
// session's worker alive, and a reload or a restart forgets it until the next answer.

import { BACKGROUND_CONTEXT, reportError, withTicks } from "@earendil-works/pi-roam/v1";
import {
	type Agent,
	CompactionTask,
	type ConversationId,
	type Extension,
	GenerationTask,
	type Harness,
	hook,
	LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { type HeldThing, topLevel } from "@earendil-works/pi-roam/v1/worker/harness";
import type { AutocompactDefaultsKind } from "./contract.ts";
import type { LastRequest, LastRequests } from "./last-requests.ts";
import { resolveEffectivePolicy } from "./policy.ts";
import { pays } from "./savings.ts";

/** What idle compaction needs from the session's worker. */
export type IdleHost = {
	/** The session's Durable harness; `undefined` while it isn't open. */
	harness(): Harness | undefined;
	readonly requests: Pick<LastRequests, "warm">;
	/** Whether idle conversations are to be compacted here, and a conversation of `agent` is compacted by itself at all. */
	wanted(agent: Agent): boolean;
	/** Counts the countdowns: the worker stays while there is one. */
	busy(delta: 1 | -1): void;
	now(): number;
	/** Runs `run` in `ms` milliseconds, unless the answer is called before. */
	after(ms: number, run: () => void): () => void;
};

/** Whether the defaults `held` have idle conversations compacted, and one of `agent` isn't to be left alone altogether. */
export function compactsIdle(
	held: HeldThing<typeof AutocompactDefaultsKind>,
	{ model, compaction }: Pick<Agent, "model" | "compaction">,
): boolean {
	const read = withTicks(held.ref, "read");
	if (read?.idle.value.compact !== true) return false;
	return resolveEffectivePolicy({
		contextWindow: undefined,
		modelKey: model === undefined ? undefined : `${model.provider}/${model.modelId}`,
		conversation: compaction,
		defaults: read.defaults.value,
	}).enabled;
}

/** A summary of a large conversation takes the model a while to start on: this long before it is too late. */
const LEAD_MS = 40_000;

export class IdleCompaction {
	readonly #host: IdleHost;
	/** The countdowns, each with what ends it. */
	readonly #counting = new Map<ConversationId, () => void>();
	readonly #compacting = new Set<ConversationId>();
	readonly hooks: NonNullable<Extension["hooks"]>;

	constructor(host: IdleHost) {
		this.#host = host;
		this.hooks = [
			hook(GenerationTask, {
				beforeRequest: (_request, { conversationId }) => {
					this.#stop(conversationId);
					return undefined;
				},
				onRunEnd: (_end, { conversationId }) => {
					void this.#start(conversationId);
				},
			}),
			hook(CompactionTask, {
				beforeCompact: (_compaction, { conversationId }) => {
					this.#stop(conversationId);
					return undefined;
				},
			}),
		];
	}

	/** Whether `conversation` is being compacted because it is idle. */
	compacting(conversation: ConversationId): boolean {
		return this.#compacting.has(conversation);
	}

	close(): void {
		for (const conversation of [...this.#counting.keys()]) this.#stop(conversation);
	}

	#stop(conversation: ConversationId): void {
		this.#counting.get(conversation)?.();
	}

	async #start(conversation: ConversationId): Promise<void> {
		const warm = this.#host.requests.warm(conversation);
		if (warm === undefined) return;
		await this.#reporting(async () => {
			if (!(await this.#due(conversation, warm.last))) return;
			// Another request or the worker's end came first.
			if (this.#host.requests.warm(conversation)?.last !== warm.last) return;
			this.#stop(conversation);
			const cancel = this.#host.after(Math.max(0, warm.until - LEAD_MS - this.#host.now()), () => {
				this.#compact(conversation, warm.last).finally(stop);
			});
			const stop = () => {
				if (this.#counting.get(conversation) !== stop) return;
				this.#counting.delete(conversation);
				cancel();
				this.#host.busy(-1);
			};
			this.#counting.set(conversation, stop);
			this.#host.busy(1);
		});
	}

	#compact(conversation: ConversationId, last: LastRequest): Promise<void> {
		return this.#reporting(async () => {
			if (!(await this.#due(conversation, last))) return;
			const { harness } = last;
			const live = await harness.snapshot(LiveDoc, conversation, BACKGROUND_CONTEXT);
			if (live?.run !== undefined || live?.compactions !== undefined) return;
			const handle = await harness.conversation(conversation, BACKGROUND_CONTEXT);
			if (handle === undefined || this.#host.requests.warm(conversation)?.last !== last) return;
			this.#compacting.add(conversation);
			try {
				await harness.waitForTask(await handle.compact(undefined, BACKGROUND_CONTEXT), BACKGROUND_CONTEXT);
			} finally {
				this.#compacting.delete(conversation);
			}
		});
	}

	/** Whether `conversation`, whose last request is `last`, is one to compact while it is idle. */
	async #due(conversation: ConversationId, { harness, model, tokens }: LastRequest): Promise<boolean> {
		if (!pays(model, tokens)) return false;
		const handle = await harness.conversation(conversation, BACKGROUND_CONTEXT);
		const agent = await handle?.agent(BACKGROUND_CONTEXT);
		if (agent?.model?.provider !== model.provider || agent.model.modelId !== model.id) return false;
		if (!this.#host.wanted(agent)) return false;
		// Nobody continues a subagent's conversation once it reported.
		const commit = harness.commit.bind(harness);
		return topLevel({ commit, conversationId: conversation }, BACKGROUND_CONTEXT);
	}

	async #reporting(work: () => Promise<void>): Promise<void> {
		const harness = this.#host.harness();
		try {
			await work();
		} catch (error) {
			// A harness that closed meanwhile refuses everything: no failure.
			if (harness !== undefined && this.#host.harness() === harness)
				reportError("autocompact: compacting an idle conversation", error, BACKGROUND_CONTEXT);
		}
	}
}
