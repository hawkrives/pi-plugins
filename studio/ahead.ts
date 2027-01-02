// What a chat needs before it can be drawn, asked for before it is: at the press on its row or app, while the finger is still
// down, and for the last few shown again and again, so that they stand at once however long a person was away from them. Each
// question to Pi takes a phone on its way as long as the way there and back, and one waited for another. It is Pi's own
// hold ahead (its page.md), which lives for half a minute and follows what changes, so nothing here can be old.
import { sessionOf, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { type PreHold, preHoldLocate, usePreHold, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { preHoldSessionComposer } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { useShownSession } from "./shown.ts";

const FACTS = ["activity"] as const;
const NOTHING = [] as const;
/** As many as a person goes back and forth between. */
const LAST = 3;
/** Pi lets go of what nobody shows after 30 s. */
const AGAIN_MS = 20_000;

type Chat = { readonly session: WorkspaceId; readonly main: ConversationKey };

/** Which conversation of it is shown, by what Pi's lists say of a session. */
export const mainOf = (summary: unknown) => ((summary as SessionSummary | null)?.main ?? ROOT_MAIN) as ConversationKey;

export function holdAhead(preHold: PreHold, { session, main }: Chat): void {
	const id = sessionOf(session);
	preHoldLocate(preHold, { kind: "workspace", workspace: session });
	preHold(Workspace, { workspace: session }, FACTS);
	preHold(AgentConversation, { session: id, conversation: main }, NOTHING);
	preHoldSessionComposer(preHold, id, main);
}

/** The last shown first. */
let last: readonly Chat[] = [];

export function ChatsKept() {
	const preHold = usePreHold();
	const session = useShownSession();
	const held = useWorkspace(session, FACTS);
	const main = held.kind === "ready" ? mainOf(held.held.data.activity.summary) : undefined;
	useEffect(() => {
		if (session === undefined || main === undefined) return;
		last = [{ session, main }, ...last.filter((each) => each.session !== session)].slice(0, LAST);
	}, [session, main]);
	useEffect(() => {
		const timer = setInterval(() => {
			if (!document.hidden) for (const chat of last) holdAhead(preHold, chat);
		}, AGAIN_MS);
		return () => clearInterval(timer);
	}, [preHold]);
	return null;
}
