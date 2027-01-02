// What is remembered between checks: the watches, and what is known of each task's repositories.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Mark } from "./eyes.ts";
import type { Watch } from "./watch.ts";

/** What is remembered of one repository of a task. */
export type Repo = {
	name: string;
	nextSearch: number;
	failures: number;
	/** Why its branch can't be searched; empty while it can. */
	problem: string;
	/** The heads of MRs that merged into the default branch since the task was first seen. */
	landed: string[];
	/** The links of MRs that stopped being watched by hand, or were taken over: the search leaves them. */
	dropped?: string[];
	/** The request its task was started from has been watched. */
	adopted?: boolean;
};
export type Seen = { session: SessionId; firstSeen: number; repos: Repo[]; ready: boolean; judgeAt: number };
/** A message written and not yet known to have arrived. Its id lets the session take it once. */
export type Outbox = { session: string; id: string; text: string; retryAt: number };
export type Memory = { tasks: Seen[]; watches: Watch[]; outboxes?: Outbox[]; marks?: Mark[] };
