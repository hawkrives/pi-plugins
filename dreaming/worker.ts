// On a session's worker: copies what is new in its conversations to the server, and says while its agents work. The
// server's marks, not the notifications, say what is left to copy.

import {
	awaitWithContext,
	type Context,
	contribute,
	defineFacet,
	type Reference,
	reportError,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type ConversationRecord,
	type Cursor,
	type EntryId,
	type Harness,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { said } from "./collect.ts";
import { Feed, type QueuedMessage } from "./own.ts";
import { dreamingPlugin } from "./plugin.ts";

const PAGE = 32;
const BEAT_MS = Math.max(100, 30_000 * (Number(process.env.PI_DREAMING_TIME_SCALE) || 1));
const RETRY_MS = 5000;

/** Copies what of `record`'s conversation is past its mark. */
async function catchUp(
	feed: Reference<typeof Feed>,
	harness: Harness,
	record: ConversationRecord,
	context: Context,
): Promise<void> {
	const conversation = conversationKey(record.id);
	const mark = await feed.mark({ conversation }, context);
	if (mark === null) return;
	const transcript = await harness.conversation(record.id, context);
	if (transcript === undefined) return;
	const upper = (await transcript.entries({}, 1, undefined, context)).items[0]?.id ?? 0;
	// A fork's inherited entries are its parent's.
	let through = Math.max(mark.through, record.parent?.at ?? 0);
	while (through < upper) {
		context.abortSignal?.throwIfAborted();
		const { items } = await transcript.entries(
			{ minEntryId: (through + 1) as EntryId, maxEntryId: upper, order: "ascending" },
			PAGE,
			undefined,
			context,
		);
		if (items.length === 0) return;
		const messages: QueuedMessage[] = [];
		for (const entry of items) {
			const found = mark.read ? said(entry, record.owner === undefined) : undefined;
			if (found !== undefined && found.at >= mark.since) messages.push({ ...found });
		}
		through = items.at(-1)!.id;
		await feed.add({ conversation, through, messages }, context);
	}
}

async function conversations(harness: Harness, context: Context): Promise<ConversationRecord[]> {
	const found: ConversationRecord[] = [];
	let cursor: Cursor | undefined;
	do {
		const page = await harness.commit((tx) => tx.scanConversations({}, 100, cursor), context);
		found.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined);
	return found;
}

export default defineFacet((host) => {
	contribute(host, dreamingPlugin.id("collect"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		self.onLive(async (ctx) => {
			const feed = runtime.value.host.hold(Feed, {}, ctx);
			let wake = Promise.withResolvers<void>();
			let observation: { detach(): void } | undefined;
			/** The conversations with new entries; `all`: every one is to be looked at. */
			let all = true;
			const dirty = new Set<ConversationId>();
			const attach = () => {
				observation?.detach();
				observation = harness.value?.durable.observeCommits({
					advance: ({ changes }) => {
						for (const change of changes) {
							if (change.type !== "entry") continue;
							dirty.add(change.value.conversationId);
							wake.resolve();
						}
					},
					end: () => {},
				});
				all = true;
				wake.resolve();
			};
			const opened = await harness.watch(ctx);
			opened.start(async () => attach());
			attach();
			/** Says that the session works, for as long as it does. */
			const beats = async () => {
				for (;;) {
					const open = harness.value;
					if (open !== undefined && !open.closing && open.active.value) await feed.beat({}, ctx);
					await sleep(BEAT_MS, ctx);
				}
			};
			void beats().catch(() => undefined);
			try {
				for (;;) {
					await awaitWithContext(wake.promise, ctx);
					wake = Promise.withResolvers();
					const open = harness.value;
					if (open === undefined || open.closing) continue;
					busy.set(1);
					const every = all;
					const changed = new Set(dirty);
					all = false;
					dirty.clear();
					try {
						for (const record of await conversations(open.durable, ctx)) {
							if (every || changed.has(record.id)) await catchUp(feed, open.durable, record, ctx);
						}
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						// The marks say what is left; all are looked at again.
						all = true;
						// Never with the text it was copying.
						reportError("dreaming: copying failed", new Error((error as Error).name), ctx);
						void sleep(RETRY_MS, ctx).then(
							() => wake.resolve(),
							() => {},
						);
					} finally {
						if (!ctx.abortSignal?.aborted) busy.set(0);
					}
				}
			} catch (error) {
				if (!ctx.abortSignal?.aborted) throw error;
			} finally {
				observation?.detach();
				await opened.stop();
				feed.release();
			}
		});
	});
});
