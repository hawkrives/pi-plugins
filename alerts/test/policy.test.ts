import assert from "node:assert/strict";
import { test } from "node:test";
import { due, type Item, kindOf, quietAt, words } from "../policy.ts";

const item = (kind: Item["kind"], session: string, since = 0): Item => ({
	key: `${kind}:${session}:${since}`,
	kind,
	session,
	place: session || "project",
	since,
});

test("quiet hours follow the zone and may run past midnight", () => {
	const quiet = { on: true, from: "22:00", to: "07:00", zone: "America/Chicago" };
	const at = (time: string) => Date.parse(`2026-07-01T${time}:00-05:00`);
	assert.ok(quietAt(quiet, at("22:00")));
	assert.ok(quietAt(quiet, at("03:00")));
	assert.ok(!quietAt(quiet, at("07:00")));
	assert.ok(!quietAt(quiet, at("12:00")));
	assert.ok(!quietAt({ ...quiet, on: false }, at("23:00")));
	const day = { on: true, from: "09:00", to: "10:00", zone: "America/Chicago" };
	assert.ok(quietAt(day, at("09:30")));
	assert.ok(!quietAt(day, at("10:30")));
});

test("an alert waits, then takes those that came with it", () => {
	const items = [item("question", "a", 0), item("approval", "b", 10_000), item("failed", "c", 25_000)];
	assert.deepEqual(due(items, 30, 29_000), []);
	assert.deepEqual(due(items, 30, 30_000), items.slice(0, 2));
});

test("the words say the kind and count, never more", () => {
	assert.deepEqual(words([item("question", "s1")], "Fix it"), {
		title: "Fix it",
		body: "A question is waiting",
		path: "/at/w/s1",
	});
	assert.deepEqual(words([item("failed", "s1")], ""), {
		title: "A session",
		body: "The session failed",
		path: "/at/w/s1",
	});
	assert.deepEqual(words([item("approval", "s1"), item("approval", "s2"), item("failed", "s3")], ""), {
		title: "Pi",
		body: "2 approvals, 1 failed session",
		path: "/at/w/s1/-/~inbox",
	});
	assert.equal(words([item("request", "")], "").path, "/at/w/project/-/~inbox");
	assert.equal(words([item("failed", "s1"), item("finished", "s2")], "").path, "/");
	assert.equal(kindOf("pi.things.question"), "question");
	assert.equal(kindOf("natsume.tasks.finish"), "approval");
	assert.equal(kindOf("pi.mcp.sign-in"), "request");
});
