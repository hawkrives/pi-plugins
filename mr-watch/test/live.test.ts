// GitLab's websocket against a stand-in. Most cases are mosa's (rex-orca), ported with its code.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { mrRef } from "../../shared/forge/refs.ts";
import { type CableEvent, openCable } from "../cable.ts";
import { channels, Live } from "../live.ts";
import { type MrState, NOTHING_SEEN } from "../state.ts";
import { cableServer } from "./cable-server.ts";

const quick = (url: string, token: string) => ({
	url,
	token,
	origin: "https://gitlab.com",
	minBackoff: 10,
	maxBackoff: 40,
	idleTimeout: 500,
	stableAfter: 500,
});

async function until(what: () => boolean) {
	for (let tries = 0; tries < 400 && !what(); tries++) await delay(10);
	assert.ok(what(), what.toString());
}

const ref = mrRef("gitlab", "gitlab.com", "g/r", 5);
const state: MrState = {
	...NOTHING_SEEN,
	gitlab: { mr: "gid://gitlab/MergeRequest/11", project: "gid://gitlab/Project/22" },
	pipeline: { id: "gid://gitlab/Ci::Pipeline/33", status: "running", failedJobs: [] },
};

test("subscribes to what tells of an MR's changes, with the host's login", async () => {
	const server = await cableServer();
	const live = new Live((_host, token) => quick(server.url, token));
	try {
		assert.equal(channels(ref, NOTHING_SEEN).size, 0, "not before the MR was read");
		await live.follow([{ ref, state }], async () => "secret");
		await until(() => server.connections[0]?.received.length === 4);
		const [first] = server.connections;
		assert.equal(first!.headers.authorization, "Bearer secret");
		assert.equal(first!.headers.origin, "https://gitlab.com");
		const subscribed = first!.received.map((each) => JSON.parse(each.identifier));
		assert.deepEqual(subscribed.map((each) => each.operationName ?? each.channel).sort(), [
			"Noteable::NotesChannel",
			"approvals",
			"mergeStatus",
			"pipelineStatus",
		]);
		const notes = subscribed.find((each) => each.channel === "Noteable::NotesChannel");
		assert.deepEqual([notes.project_id, notes.noteable_id], [22, 11]);

		await until(() => live.covers(ref));
		assert.equal(live.take().size, 0);
		first!.say({ identifier: first!.received[0]!.identifier, message: {} });
		await delay(50);
		assert.deepEqual([...live.take()], [ref.url]);

		// A drop: looked at once, and subscribed anew.
		first!.drop();
		await until(() => server.connections[1]?.received.length === 4);
		await until(() => live.covers(ref));
		assert.deepEqual([...live.take()], [ref.url]);

		server.connections[1]!.say({ type: "reject_subscription", identifier: first!.received[0]!.identifier });
		await until(() => !live.covers(ref));

		await live.follow([], async () => "secret");
		assert.ok(!live.covers(ref));
	} finally {
		live.close();
		server.close();
	}
});

test("contacts no host without a login", async () => {
	const server = await cableServer();
	const live = new Live((_host, token) => quick(server.url, token));
	try {
		await live.follow([{ ref, state }], async () => undefined);
		await delay(50);
		assert.equal(server.connections.length, 0);
	} finally {
		live.close();
		server.close();
	}
});

test("stops when the token is refused, and after silence connects again", async () => {
	const server = await cableServer();
	const events: CableEvent["kind"][] = [];
	const silent = openCable(quick(server.url, "t"), (event) => events.push(event.kind));
	try {
		// Nothing more is said, so the connection counts as dead.
		await until(() => server.connections.length === 2);
		assert.deepEqual(events.slice(0, 2), ["up", "down"]);
		server.connections[1]!.say({ type: "disconnect", reason: "unauthorized" });
		await until(() => events.includes("refused"));
		await delay(100);
		assert.equal(server.connections.length, 2);
	} finally {
		silent.close();
		server.close();
	}
});
