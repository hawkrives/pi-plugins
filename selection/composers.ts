// The way from the menu into the message boxes on the page: each composer has a part of ours in it, which draws nothing.
// A session's composer takes quotes while it is there; a new session's takes the one left for its place.
import { Composer } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComposerButtonProps, ComposerSegment } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";

type Value = readonly ComposerSegment[];
/** Writes a value into a composer on a line of its own, and puts the caret after it. */
type Write = (value: Value) => boolean;

/** A conversation's key is its own only in its session, and a page may show two. */
const composers = new Map<string, Write>();
const keyOf = (session: SessionId | undefined, conversation: ConversationKey) => `${session ?? ""}/${conversation}`;

/** The writer of `conversation`'s composer; none where the person may not write. */
export function composerOf(session: SessionId | undefined, conversation: ConversationKey): Write | undefined {
	return composers.get(keyOf(session, conversation));
}

/** What the next new session's composer at `place` starts with. A start screen that never comes leaves nothing behind. */
let left: { readonly place: WorkspaceId; readonly value: Value; readonly until: number } | undefined;
const LEFT_FOR = 15_000;

export function leaveFor(place: WorkspaceId, value: Value): void {
	left = { place, value, until: Date.now() + LEFT_FOR };
}

export function ComposerHand({ where }: ComposerButtonProps): null {
	const actions = Composer.useActions();
	const { session, conversation, workspace } = where;
	useEffect(() => {
		const write: Write = (value) => {
			if (!actions.insert([...value] as Parameters<typeof actions.insert>[0], { startLine: true })) return false;
			actions.focus({ at: "caret" });
			return true;
		};
		if (conversation !== undefined) {
			const key = keyOf(session, conversation);
			composers.set(key, write);
			return () => {
				if (composers.get(key) === write) composers.delete(key);
			};
		}
		if (session !== undefined) return;
		// The field is ready only after its parts are.
		const timer = setInterval(() => {
			if (left === undefined || left.place !== workspace || left.until < Date.now()) clearInterval(timer);
			else if (write(left.value)) left = undefined;
		}, 50);
		return () => clearInterval(timer);
	}, [actions, session, conversation, workspace]);
	return null;
}
