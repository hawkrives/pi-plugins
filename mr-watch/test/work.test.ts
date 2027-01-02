// What the buttons and facts of Replies go by, from what MR watch remembers and what the checkouts hold.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { mrRef } from "../../shared/forge/refs.ts";
import type { Memory } from "../memory.ts";
import type { MrState } from "../state.ts";
import { newWatch, type Watch } from "../watch.ts";
import { type Checkout, sessionWork } from "../work.ts";

const SESSION = "s1" as SessionId;

const watch = (repo: string, number: number, state: Partial<MrState> = {}, forge: "github" | "gitlab" = "gitlab") => {
	const ref = mrRef(forge, `${forge}.com`, `o/${repo}`, number);
	const made = newWatch(SESSION, repo, ref, 0);
	return { ...made, state: { ...made.state, lifecycle: "open", ...state } } as Watch;
};
const memory = (watches: Watch[], ready = false): Memory => ({
	tasks: [{ session: SESSION, firstSeen: 0, ready, judgeAt: 0, repos: [] }],
	watches,
});
const checkout = (repo: string, has: Partial<Checkout> = {}): Checkout => ({
	repo,
	uncommitted: false,
	unpushed: false,
	beyondMain: false,
	forge: "gitlab",
	...has,
});
const RULE = "Finished work here goes out in a pull or merge request, never straight to main.";

test("work with no request can have one opened, on the forge of its repository", () => {
	const work = sessionWork(memory([]), SESSION, [
		checkout("docs"),
		checkout("api", { beyondMain: true, unpushed: true, forge: "github" }),
	]);
	assert.equal(work.open, "github");
	assert.equal(work.request, undefined);
	assert.equal(work.holds, true);
	assert.deepEqual(work.facts, [RULE]);
});

test("an open request is the one to view, and none is opened for its repository", () => {
	const work = sessionWork(memory([watch("api", 12)]), SESSION, [checkout("api", { beyondMain: true })]);
	assert.deepEqual(work.request, { number: 12, forge: "gitlab", url: "https://gitlab.com/o/api/-/merge_requests/12" });
	assert.equal(work.open, undefined);
	assert.equal(work.holds, true);
});

test("a second repository with work and no request can still have one opened", () => {
	const work = sessionWork(memory([watch("api", 12)]), SESSION, [
		checkout("api", { beyondMain: true }),
		checkout("web", { beyondMain: true }),
	]);
	assert.equal(work.open, "gitlab");
});

test("of several requests the one in trouble is viewed, and its trouble is told", () => {
	const failed = { pipeline: { id: "1", status: "failed" as const, failedJobs: [] } };
	const work = sessionWork(
		memory([watch("api", 1), watch("web", 2, failed), watch("cli", 3, { conflict: true, openThreads: 2 })]),
		SESSION,
		[],
	);
	assert.equal(work.request?.number, 2);
	assert.deepEqual(work.facts, [
		"CI failed on o/web!2.",
		"o/cli!3 conflicts with its target branch.",
		"o/cli!3 has 2 open review threads.",
		RULE,
	]);
});

test("merged work that is ready asks for nothing new, and holds nothing back", () => {
	const merged = watch("api", 12, { lifecycle: "merged" });
	// A squash merge leaves its commits off the default branch.
	const work = sessionWork(memory([merged], true), SESSION, [checkout("api", { beyondMain: true })]);
	assert.equal(work.ready, true);
	assert.equal(work.open, undefined);
	assert.equal(work.request, undefined);
	assert.equal(work.holds, false);
	assert.deepEqual(work.facts, ["o/api!12 is merged.", RULE]);
});

test("uncommitted work holds a session back", () => {
	assert.equal(sessionWork(memory([]), SESSION, [checkout("api", { uncommitted: true })]).holds, true);
	assert.equal(sessionWork(memory([]), SESSION, [checkout("api")]).holds, false);
});

test("issues and waits for another's request are not the session's work", () => {
	const issue = watch("api", 4, { issue: { linked: [] } });
	const waits = { ...watch("api", 5), untilMerged: true };
	const work = sessionWork(memory([issue, waits]), SESSION, []);
	assert.equal(work.request, undefined);
	assert.equal(work.holds, false);
});
