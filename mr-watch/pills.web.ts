// The buttons MR watch puts above the message box, for `tung.replies`: the page's half. The server's says when each
// fits (`replies.ts`).

import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CallSplitIcon,
	CheckIcon,
	slotOf,
	useHeld,
	useHost,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { PillAction } from "../replies/contract.web.ts";
import { AskedFinishSlot } from "../tasks/contract.web.ts";
import type { SessionWork } from "./contract.ts";
import { messages } from "./messages.ts";
import { FINISH_TASK, OPEN_REQUEST, VIEW_REQUEST } from "./plugin.ts";
import { useWatched } from "./web.tsx";

/** Where the session's task stands; `undefined` for whoever MR watch doesn't let in. */
function useWork(session: SessionId): SessionWork | "wait" | undefined {
	const watched = useWatched();
	const ask = watched.kind === "ready" ? watched.held.can.manage?.sessionWork : undefined;
	const [found, setFound] = useState<SessionWork | null>();
	useEffect(() => {
		if (ask === undefined) return;
		const gone = new AbortController();
		const tell = (work: SessionWork | null) => {
			if (!gone.signal.aborted) setFound(work);
		};
		ask({ session }, withAbortSignal(gone.signal, BACKGROUND_CONTEXT)).then(tell, () => tell(null));
		return () => gone.abort();
	}, [ask, session]);
	if (watched.kind === "waiting" || (ask !== undefined && found === undefined)) return "wait";
	return ask === undefined ? undefined : (found ?? undefined);
}

const NOTHING = [] as const;

const useOpenRequest: PillAction["use"] = ({ session, conversation }) => {
	const { t } = useMessages(messages);
	const work = useWork(session);
	const held = useHeld(AgentConversation, { session, conversation }, NOTHING);
	const send = held.kind === "ready" ? held.held.can.send : undefined;
	if (work === "wait" || held.kind === "loading") return "wait";
	if (work?.open === undefined || send === undefined) return undefined;
	const github = work.open === "github";
	return {
		title: messages.message(github ? "pillOpenPr" : "pillOpenMr"),
		run: async (context) => {
			const words = t(github ? "askOpenPr" : "askOpenMr");
			await send.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, context);
			return { said: messages.message("askedOpen") };
		},
	};
};

const useViewRequest: PillAction["use"] = ({ session }) => {
	const work = useWork(session);
	if (work === "wait") return work;
	if (work?.request === undefined) return undefined;
	const { forge, number, url } = work.request;
	return { title: messages.message("pillView", `${forge === "github" ? "#" : "!"}${number}`), href: url };
};

const INFO = ["info"] as const;

const useFinishTask: PillAction["use"] = ({ session }) => {
	const work = useWork(session);
	const host = useHost();
	const held = useWorkspace(session, INFO);
	if (work === "wait" || held.kind === "loading") return "wait";
	if (!work?.ready || held.kind !== "ready") return undefined;
	const { name } = held.held.data.info;
	return {
		run: async () => {
			slotOf(host, AskedFinishSlot).set({ session, name, review: true });
			return undefined;
		},
	};
};

export const PILLS: readonly PillAction[] = [
	{ id: OPEN_REQUEST, title: messages.message("pillOpenPr"), icon: CallSplitIcon, use: useOpenRequest },
	{ id: VIEW_REQUEST, title: messages.message("pillView", ""), icon: CallSplitIcon, use: useViewRequest },
	{ id: FINISH_TASK, title: messages.message("pillFinish"), icon: CheckIcon, use: useFinishTask },
];
