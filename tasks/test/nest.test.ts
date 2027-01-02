// Where workers stand in the sidebar's list of sessions.

import assert from "node:assert/strict";
import { test } from "node:test";
import { nested } from "../nest.ts";

const rows = (names: string) => names.split(" ").map((workspace) => ({ workspace }));
const names = (list: readonly { readonly workspace: string }[]) => list.map(({ workspace }) => workspace).join(" ");
const ABOVE = new Map([
	["w1", "boss"],
	["w2", "boss"],
]);
const NONE = new Set<string>();

test("workers come right after their coordinator, each list in the order it had", () => {
	const all = rows("w2 other boss w1 last");
	const { sessions, workers, coordinators } = nested(all, all, ABOVE, NONE);
	assert.equal(names(sessions), "other boss w2 w1 last");
	assert.deepEqual([...workers], ["w2", "w1"]);
	assert.deepEqual([...coordinators], ["boss"]);
});

test("a folded coordinator keeps its fold and hides its workers", () => {
	const all = rows("boss w1 w2 other");
	const { sessions, coordinators } = nested(all, all, ABOVE, new Set(["boss"]));
	assert.equal(names(sessions), "boss other");
	assert.deepEqual([...coordinators], ["boss"]);
});

test("workers whose coordinator is gone stand on their own", () => {
	const all = rows("w1 other w2");
	const { sessions, workers, coordinators } = nested(all, all, ABOVE, NONE);
	assert.equal(names(sessions), "w1 other w2");
	assert.equal(workers.size + coordinators.size, 0);
});

test("a pinned coordinator stays above its workers; a pinned worker, and one whose workers are all pinned, don't", () => {
	const all = rows("boss w1 w2 other");
	assert.equal(names(nested(rows("w1 w2 other"), all, ABOVE, NONE).sessions), "boss w1 w2 other");
	assert.equal(names(nested(rows("boss w2 other"), all, ABOVE, NONE).sessions), "boss w2 other");
	assert.equal(names(nested(rows("other"), all, ABOVE, NONE).sessions), "other");
});
