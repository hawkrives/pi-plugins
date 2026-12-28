// MR watch 0.1.1, as far as its stored data goes: for the test that opens what it wrote. Never change the shapes.

import { admin, arr, bool, method, obj, oneOf, plugin, SessionId, str } from "@earendil-works/pi-roam/v1";

export const oldPlugin = plugin("natsume.mr-watch");

export const messages = oldPlugin.messages({ en: { tickManage: "See watched merge requests" } });

export const Row = obj({
	session: SessionId,
	repo: str({ max: 100 }),
	label: str(),
	url: str(),
	lifecycle: oneOf("open", "merged", "closed"),
	pipeline: oneOf("none", "running", "passed", "failed", "manual", "canceled", "skipped"),
	conflict: bool(),
	held: bool(),
	problem: str(),
});

export const Board = obj({
	rows: arr(Row),
	ready: arr(SessionId),
	problems: arr(obj({ session: SessionId, repo: str(), words: str() })),
});

export const OldKind = oldPlugin.thing("watch", {
	version: 1,
	state: { board: Board },
	// 0.1.1's `check` did the watching; here it stores what the test hands it.
	methods: { check: method(obj({ memory: str(), board: str() })) },
	ticks: {
		manage: { label: messages.message("tickManage"), for: "people", gives: ["board", "check"], atLeast: admin },
	},
	seed: { name: "MR watch", input: {} },
});
