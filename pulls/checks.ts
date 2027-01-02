// The order of checks: what needs a person, then what runs, then the rest.

import type { Check, CheckState } from "./contract.ts";

const ORDER: readonly CheckState[] = [
	"failed",
	"warned",
	"running",
	"waiting",
	"manual",
	"canceled",
	"passed",
	"skipped",
];

export const inOrder = (checks: readonly Check[]): Check[] =>
	checks.toSorted((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name));

/** It has started, so a job has a log. */
export const hasRun = (state: CheckState) => state !== "waiting" && state !== "manual" && state !== "skipped";

/** More may come of them by themselves. */
export const isGoing = ({ state }: Check) => state === "running" || state === "waiting";
