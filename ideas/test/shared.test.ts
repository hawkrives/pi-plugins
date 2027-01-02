import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlainProject, mayShare, merge, ownerOf, type Shared, same, wordsOf } from "../shared.ts";

const BASE: Shared = {
	idea: "i",
	title: "Retry",
	text: "Retry it.",
	repos: ["github.com/ann/api"],
	session: "s",
	by: "Fix login",
	recordedOn: "main",
	createdAt: 1,
	state: "open",
	endedAt: 0,
	task: "",
	taskOn: "main",
	into: "",
	rewritten: false,
	edited: false,
	claim: "",
	claimedBy: "",
	claimOn: "main",
};
const but = (change: Partial<Shared>): Shared => ({ ...BASE, ...change });

test("an owner is a host and a name, however it is typed", () => {
	assert.equal(ownerOf(" https://GitHub.com/Ann/ "), "github.com/ann");
	assert.equal(ownerOf("gitlab.com/group/sub"), "gitlab.com/group/sub");
	// A whole forge is no owner: everything on it would leave.
	for (const typed of ["", "github.com", "github.com/", "ann", "/", "a b.com/x", "github.com/../x", "-x.com/y"]) {
		assert.equal(ownerOf(typed), undefined, typed);
	}
});

test("an idea leaves only when every repository belongs to a listed owner", () => {
	const owners = ["github.com/ann", "gitlab.com/home/sub"];
	assert.ok(mayShare(["github.com/ann/api", "gitlab.com/home/sub/x"], false, owners));
	assert.ok(!mayShare(["github.com/ann/api", "gitlab.com/work/x"], true, owners));
	// The owner's whole name, not how it begins.
	assert.ok(!mayShare(["github.com/annette/api"], false, owners));
	assert.ok(!mayShare(["gitlab.com/home/other"], false, owners));
	assert.ok(!mayShare([], false, owners));
	assert.ok(mayShare([], true, owners));
	assert.ok(!mayShare([], true, []));
});

test("a project from the other machine is a plain name, never a path", () => {
	assert.ok(isPlainProject("github.com/ann/api"));
	for (const project of ["/home/ann/api", "github.com", "github.com/Ann/api", "github.com/ann/../x", "a b.com/x/y"]) {
		assert.ok(!isPlainProject(project), project);
	}
});

test("changes to different parts are joined", () => {
	const own = but({ text: "Retry it thrice.", edited: true });
	const main = but({ title: "Retry the fetch", claim: "m", claimedBy: "Main's", claimOn: "main" });
	const { idea, conflict } = merge(BASE, own, main, null);
	assert.ok(!conflict);
	assert.deepEqual(
		[idea.title, idea.text, idea.edited, idea.claim],
		["Retry the fetch", "Retry it thrice.", true, "m"],
	);
	// Unchanged here, main's is taken whole; unchanged there, this one's stays.
	assert.ok(same(merge(BASE, BASE, main, null).idea, main));
	assert.ok(same(merge(BASE, own, BASE, null).idea, own));
});

test("the same words changed twice wait for a person, and nothing of either is lost", () => {
	const own = but({ text: "Own.", state: "dropped", endedAt: 5 });
	const main = but({ text: "Main's." });
	const { idea, conflict } = merge(BASE, own, main, null);
	assert.ok(conflict);
	// What doesn't clash is joined already.
	assert.deepEqual([idea.text, idea.state], ["Own.", "dropped"]);
	// The same change on both is none.
	assert.ok(!merge(BASE, main, main, null).conflict);
	// Without a common copy, words that differ clash.
	assert.ok(merge(null, own, main, null).conflict);
	// Answered at main: its words are taken, unless these were changed since.
	const answered = merge(BASE, own, main, wordsOf(own));
	assert.deepEqual([answered.conflict, answered.idea.text], [false, "Main's."]);
	assert.ok(merge(BASE, but({ text: "Newer." }), main, wordsOf(own)).conflict);
});

test("started wins over ended, ended over open, and else main's stays", () => {
	const started = but({ state: "started", endedAt: 3, task: "t", taskOn: "other" });
	const dropped = but({ state: "dropped", endedAt: 2 });
	const done = but({ state: "done", endedAt: 4 });
	const state = (own: Shared, main: Shared) => merge(BASE, own, main, null).idea;
	assert.deepEqual([state(started, done).task, state(started, done).taskOn], ["t", "other"]);
	assert.equal(state(done, started).state, "started");
	assert.equal(state(done, dropped).state, "dropped");
	// Restored here, ended differently there.
	assert.equal(merge(dropped, BASE, done, null).idea.state, "done");
	// Only one of them changed it.
	assert.equal(merge(dropped, BASE, dropped, null).idea.state, "open");
});

test("main's claim stays when both claim, and no ended idea is claimed", () => {
	const own = but({ claim: "o", claimedBy: "Own", claimOn: "other" });
	const main = but({ claim: "m", claimedBy: "Main's", claimOn: "main" });
	assert.equal(merge(BASE, own, main, null).idea.claim, "m");
	assert.deepEqual(
		[merge(BASE, own, BASE, null).idea.claim, merge(BASE, own, BASE, null).idea.claimOn],
		["o", "other"],
	);
	assert.equal(merge(BASE, own, but({ state: "done", endedAt: 2 }), null).idea.claim, "");
});

test("the order of an object's keys is no change", () => {
	assert.ok(same({ a: 1, b: { c: 1, d: 2 } }, { b: { d: 2, c: 1 }, a: 1 }));
	assert.ok(!same({ a: [1, 2] }, { a: [2, 1] }));
});
