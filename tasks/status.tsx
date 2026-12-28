// What each task's agent is doing, for the Tasks page: working or failed from the row facts Pi keeps for every session
// (what the coding app's sidebar draws), and needs you from the reader's Inbox, the one place Pi records that.

import { Stack } from "@earendil-works/elanor-react";
import { RequestInbox, type SessionId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useHeldEach, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState } from "react";
import { LoadingStatus } from "../shared/page.tsx";
import { messages } from "./messages.ts";

/** A task agent's state, the one that most wants the reader first. */
export const STATES = ["needs-you", "failed", "idle", "working", "unknown", "loading"] as const;
export type TaskState = (typeof STATES)[number];

const ACTIVITY = ["activity"] as const;
const REVISION = ["revision"] as const;

/**
 * Each of `sessions`' state, live: `loading` until it is known, `unknown` where it can't be read. `error`: why the
 * Inbox can't be read, so none shows as needing the reader.
 */
export function useTaskStates(sessions: readonly SessionId[]): {
	readonly states: ReadonlyMap<SessionId, TaskState>;
	readonly error: string | undefined;
} {
	const key = sessions.join(" ");
	const params = useMemo(
		() => (key === "" ? [] : key.split(" ").map((workspace) => ({ workspace: workspace as WorkspaceId }))),
		[key],
	);
	const holds = useHeldEach(Workspace, params, ACTIVITY);
	const { waiting, error } = useWaiting();
	const states = new Map<SessionId, TaskState>(
		sessions.map((session, index) => {
			const hold = holds[index];
			if (waiting?.has(session)) return [session, "needs-you"];
			if (hold === undefined || hold.kind === "loading") return [session, "loading"];
			// Such as a session archived or deleted by hand.
			if (hold.kind !== "ready") return [session, "unknown"];
			const attention = hold.held.data.activity?.attention;
			if (attention === "failed" || attention === "working") return [session, attention];
			// Idle only once the Inbox says nothing waits.
			if (waiting === undefined) return [session, error === undefined ? "loading" : "unknown"];
			return [session, "idle"];
		}),
	);
	return { states, error };
}

/**
 * The workspaces the reader's Inbox has a request from that they can answer: what its badge counts. None while it is
 * read for the first time, and with `error` when it can't be.
 */
function useWaiting(): { readonly waiting: ReadonlySet<string> | undefined; readonly error: string | undefined } {
	const inbox = useHeld(RequestInbox, {}, REVISION);
	const held = inbox.kind === "ready" ? inbox.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [read, setRead] = useState<{ readonly waiting?: ReadonlySet<string>; readonly error?: string }>({});
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const found = new Set<string>();
			let after: Parameters<typeof held.plain.actionablePage>[0]["after"];
			do {
				const cursor = after === undefined ? {} : { after };
				const page = await held.plain.actionablePage({ limit: 100, ...cursor }, ctx);
				for (const row of page.rows) found.add(row.workspace);
				after = page.next;
			} while (after !== undefined && current);
			return found;
		}).then((result) => {
			if (!current) return;
			setRead(result.kind === "done" ? { waiting: result.value } : { error: result.error });
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	const error = inbox.kind === "failed" ? inbox.error : inbox.kind === "unavailable" ? (inbox.why ?? "") : read.error;
	return { waiting: read.waiting, error };
}

/** The state in words, behind the sidebar's mark. */
export function TaskStateLabel({ state }: { readonly state: TaskState }) {
	const { t } = useMessages(messages);
	const words = {
		"needs-you": "needsYou",
		failed: "failedState",
		idle: "idle",
		working: "working",
		unknown: "unknownState",
	} as const;
	if (state === "loading") {
		return (
			<span data-tasks-state={state}>
				<LoadingStatus label={t("loadingState")} />
			</span>
		);
	}
	return (
		<Stack align="center" data-tasks-state={state} direction="row" gap="xSmall">
			{state === "needs-you" ? (
				<span aria-hidden>●</span>
			) : (
				<SessionMark status={state === "unknown" ? "idle" : state} />
			)}
			{state === "needs-you" ? <strong>{t(words[state])}</strong> : t(words[state])}
		</Stack>
	);
}
