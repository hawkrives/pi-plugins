// Where a task's work stands, for the buttons and facts of Replies: what MR watch remembers of its requests, with what
// its checkouts hold.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ForgeKind } from "../shared/forge/refs.ts";
import type { SessionWork } from "./contract.ts";
import type { Memory } from "./memory.ts";
import { label } from "./message.ts";
import { ended, type Watch } from "./watch.ts";

/** What one repository's checkout holds. `forge`: where a request for it would open, if anywhere. */
export type Checkout = {
	repo: string;
	uncommitted: boolean;
	/** Commits on no remote. */
	unpushed: boolean;
	/** Commits neither the default branch nor a merged request holds. */
	beyondMain: boolean;
	forge?: ForgeKind | undefined;
};

const inTrouble = ({ state }: Watch) => state.pipeline?.status === "failed" || state.conflict === true;

function factsOf(watch: Watch): string[] {
	const name = label(watch.ref);
	const { lifecycle, pipeline, conflict, openThreads } = watch.state;
	if (lifecycle === "merged") return [`${name} is merged.`];
	if (ended(watch)) return [];
	return [
		...(pipeline?.status === "failed" ? [`CI failed on ${name}.`] : []),
		...(conflict ? [`${name} conflicts with its target branch.`] : []),
		...(openThreads > 0 ? [`${name} has ${openThreads} open review thread${openThreads === 1 ? "" : "s"}.`] : []),
	];
}

export function sessionWork(memory: Memory, session: SessionId, checkouts: readonly Checkout[]): SessionWork {
	const own = memory.watches.filter(
		(watch) => watch.session === session && !watch.untilMerged && watch.state.issue === undefined,
	);
	const open = own.filter((watch) => !ended(watch));
	const viewed = open.find(inTrouble) ?? open[0];
	const ready = memory.tasks.some((task) => task.session === session && task.ready);
	const toOpen = ready
		? undefined
		: checkouts.find(({ repo, beyondMain }) => beyondMain && !open.some((watch) => watch.repo === repo))?.forge;
	return {
		...(viewed && {
			request: { number: viewed.ref.number, url: viewed.ref.url, forge: viewed.ref.forge },
		}),
		...(toOpen && { open: toOpen }),
		ready,
		facts: [
			...own.flatMap(factsOf),
			"Finished work here goes out in a pull or merge request, never straight to main.",
		],
		holds: open.length > 0 || checkouts.some(({ uncommitted, unpushed }) => uncommitted || unpushed),
	};
}
