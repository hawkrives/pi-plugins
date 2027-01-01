// What the plugin's parts share of the session's worker.

import type { Context, RegistryValue, SessionId } from "@earendil-works/pi-roam/v1";
import { conversationKey, type InputAuthor, inputAuthor, type Location } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type DocumentObserver,
	type ExecutionEnv,
	InboxDoc,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";

export type Sources = {
	readonly session: SessionId;
	readonly harness: RegistryValue<OpenHarness | undefined>;
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	/** Aborted once this code is replaced by an update of the plugin, or the plugin goes. */
	readonly replaced: AbortSignal;
};

/** Where `conversation` works now. */
export async function locationOf(
	sources: Sources,
	conversation: ConversationId,
	context: Context,
): Promise<Location | undefined> {
	return sources.harness.value?.location(conversationKey(conversation), context);
}

/** The machine at `location`, if it can be reached. */
export async function envAt(sources: Sources, location: Location, context: Context): Promise<ExecutionEnv | undefined> {
	return sources.harness.value?.env(location, context);
}

const isPerson = (author: InputAuthor | undefined) => author?.kind === "person";

/**
 * Calls `waits` once a person's message waits for the running turn of `conversation`, also when one does already. The
 * answer ends the watch.
 */
export async function onPersonWaiting(
	documents: DocumentObserver,
	conversation: ConversationId,
	waits: () => void,
	context: Context,
): Promise<() => Promise<unknown>> {
	const inbox = await documents.watchDoc(InboxDoc, conversation, context);
	if (inbox === undefined) return async () => {};
	let told = false;
	const look = () => {
		if (told || !inbox.value.items.some((item) => item.mode === "steer" && isPerson(inputAuthor(item.entry)))) return;
		told = true;
		waits();
	};
	inbox.start(async () => look());
	look();
	return () => inbox.stop();
}
