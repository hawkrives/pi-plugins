// Which of a pull request's checks count, and which failed: GitHub lists those of older runs too.

import { type Json, textOf } from "./forge.ts";

/** How a check run or a commit status is doing; empty for a check run that hasn't ended. */
export const checkOutcome = (check: Json) => textOf(check.__typename === "CheckRun" ? check.conclusion : check.state);

const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "CANCELLED", "ACTION_REQUIRED"]);
export const checkFailed = (check: Json) => FAILED.has(checkOutcome(check));

/**
 * Whether a newer run of the workflow that made `check`, started by the same kind of event, replaced it. GitHub itself
 * leaves out what a rerun replaced, so two checks in one run are different jobs, even under one name.
 */
export function replaced(check: Json, all: readonly Json[]): boolean {
	const own = check.checkSuite?.workflowRun;
	if (typeof own?.databaseId !== "number") return false;
	return all.some((other) => {
		const newer = other.checkSuite?.workflowRun;
		return (
			typeof newer?.databaseId === "number" &&
			newer.databaseId > own.databaseId &&
			newer.workflow?.databaseId === own.workflow?.databaseId &&
			newer.event === own.event &&
			// A run makes some checks only once others have ended, so a canceled one may not have its successor yet.
			(other.name === check.name || checkOutcome(check) === "CANCELLED")
		);
	});
}
