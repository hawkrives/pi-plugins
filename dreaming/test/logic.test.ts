import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { type Candidate, changeKey, factKey, factsOf, type Known, refusal } from "../checks.ts";
import { MESSAGE_MAX, said } from "../collect.ts";
import { CHUNK, CHUNKS, chunks, type Message, type Proposed, reconciled } from "../night.ts";
import { after, due, lastSlot, tellTime } from "../schedule.ts";
import { HIDDEN, hide } from "../secrets.ts";

const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();

test("a night is due once, also after days asleep, and a failed one is tried once more", () => {
	const start = { slot: lastSlot(at(1, 12), "03:00"), attempts: 0, retryAt: 0 };
	assert.equal(start.slot, at(1, 3));
	assert.equal(due(start, at(2, 2, 59), "03:00"), undefined);
	assert.equal(due(start, at(2, 3), "03:00"), at(2, 3));
	// Five nights slept through are one.
	assert.equal(due(start, at(7, 9), "03:00"), at(7, 3));
	const failed = after(start, at(2, 3), true, at(2, 3), 3_600_000);
	assert.equal(due(failed, at(2, 3, 30), "03:00"), undefined);
	assert.equal(due(failed, at(2, 4), "03:00"), at(2, 3));
	const again = after(failed, at(2, 3), true, at(2, 4), 3_600_000);
	assert.equal(due(again, at(2, 23), "03:00"), undefined);
	assert.equal(due(again, at(3, 3), "03:00"), at(3, 3));
	assert.equal(tellTime(at(2, 3, 5), "08:00"), at(2, 8));
	// Made up during the day: told at once.
	assert.equal(tellTime(at(2, 10), "08:00"), at(2, 10));
});

test("secrets are hidden by their form, and ordinary text is left alone", () => {
	const token = (start: string) => `${start}${"a1B2c3D4e5".repeat(4)}`;
	for (const start of ["glpat-", "ghp_", "sk-ant-api03-", "xoxb-", "npm_", "hvs.", "AIza"]) {
		assert.equal(hide(`The token is \`${token(start)}\`.`), `The token is \`${HIDDEN}\`.`, start);
	}
	const value = "a1b2c3d4e5f6a7b8c9d0";
	assert.equal(hide(`export API_KEY="${value}"`), `export API_KEY="${HIDDEN}"`);
	assert.equal(hide(`Authorization: Bearer ${value}`), `Authorization: Bearer ${HIDDEN}`);
	assert.equal(hide("postgres://app:hunter2@db/x"), `postgres://app:${HIDDEN}@db/x`);
	const key = `-----BEGIN RSA ${"PRIVATE KEY"}-----\n${"MIIEpAIBAAKCAQEA\n".repeat(8)}`;
	assert.equal(hide(`Key:\n${key}`), `Key:\n${HIDDEN}`);
	// Only its end was read.
	const end = `${"MIIEpAIBAAKCAQEA".repeat(4)}\nMIIE\n-----END RSA ${"PRIVATE KEY"}-----`;
	assert.equal(hide(`Key: ${end} and more`), `Key: ${HIDDEN} and more`);
	// A long run of characters, such as an image in a file, doesn't hold everything up.
	const started = performance.now();
	hide("x".repeat(3000));
	assert.ok(performance.now() - started < 2000);
	for (const same of [
		"API_KEY=changeme",
		"postgres://user:password@localhost/db",
		"docker://image:v1@sha256:0a1b2c3d",
		"The commit is 337fa70f682d83974c7d7fa9e7d89d92c31565c5.",
		"The token: it expires. Password: ask Dana.",
	]) {
		assert.equal(hide(same), same);
	}
});

const entry = (kind: string, message: object, data?: object) =>
	({ id: 7, kind, model: [{ timestamp: 1, ...message }], data }) as unknown as EntryRecord;
const text = (words: string) => ({ type: "text", text: words });

test("reads what a person typed and an agent answered, nothing else", () => {
	const person = { author: { kind: "person", person: "p1", name: "Ann" }, mentions: [{ blocks: 1 }] };
	const input = entry(
		"pi.harness.input",
		{ role: "user", content: [text("<sender/>"), text("I use jj."), text("the whole file")] },
		person,
	);
	assert.equal(said(input, true)?.text, "I use jj.");
	const agent = { author: { kind: "agent", session: "s", name: "Other" } };
	assert.equal(
		said(entry("pi.harness.input", { role: "user", content: [text("x"), text("y")] }, agent), true),
		undefined,
	);
	const answer = (stopReason: string) =>
		entry("pi.assistant", {
			role: "assistant",
			stopReason,
			content: [{ type: "thinking", thinking: "hm" }, text("It is port 80.")],
		});
	assert.equal(said(answer("stop"), true)?.text, "It is port 80.");
	assert.equal(said(answer("toolUse"), true), undefined);
	assert.equal(said(answer("stop"), false), undefined);
	assert.equal(said(entry("pi.tool-result", { role: "toolResult", content: [text("a web page")] }), true), undefined);
	const long = entry("pi.assistant", {
		role: "assistant",
		stopReason: "stop",
		content: [text("x".repeat(MESSAGE_MAX * 3))],
	});
	assert.ok(said(long, true)!.text.length < MESSAGE_MAX + 10);
});

const PAGE = {
	path: "/projects/a.md",
	title: "A",
	body: "The service listens on port 80 behind the proxy, since May.",
};
const GOOD: Candidate = {
	kind: "patch",
	path: PAGE.path,
	body: "The service listens on port 8080 behind the proxy, since June.",
	reason: "It moved.",
	facts: ["F1"],
	pages: [],
};
const KNOWN: Known = {
	read: new Map([[PAGE.path, PAGE]]),
	pending: new Set(),
	proposed: new Set(),
	rejected: new Set(),
	facts: new Map([["F1", { id: "F1", fact: "It listens on 8080.", source: "S1", search: [] }]]),
	exists: async (path) => path === PAGE.path,
};

test("a proposal is dropped unless every check holds", async () => {
	assert.equal(await refusal(GOOD, KNOWN), undefined);
	const refused: [Partial<Candidate>, Partial<Known>, RegExp][] = [
		[{ path: "/skills/a.md" }, {}, /path/],
		[{ path: "/projects/../skills/a.md" }, {}, /path/],
		[{ body: `Run with TOKEN=ghp_${"a1B2c3D4".repeat(5)} always.` }, {}, /secret/],
		[{ body: "The service listens on port 8080.\u202e hidden" }, {}, /hidden/],
		[{ body: "x".repeat(20_000) }, {}, /long/],
		[{ body: "Port 8080, nothing else." }, {}, /drops/],
		[{ body: PAGE.body }, {}, /nothing/],
		[{ facts: ["F9"] }, {}, /no session/],
		[{ path: "/projects/b.md" }, {}, /wasn't read/],
		[{ kind: "create", title: "A", description: "d" }, {}, /exists/],
		[{}, { pending: new Set([PAGE.path]) }, /waiting/],
		[{}, { proposed: new Set([changeKey(GOOD.path, GOOD.body)]) }, /before/],
		[{}, { rejected: new Set([factKey("it listens on 8080")]) }, /rejected/],
	];
	for (const [change, known, why] of refused) {
		assert.match((await refusal({ ...GOOD, ...change }, { ...KNOWN, ...known })) ?? "allowed", why);
	}
});

test("facts must be clean and from a session that was read", () => {
	const answer = `\`\`\`json\n${JSON.stringify({
		facts: [
			{ fact: "Kept.", source: "S1", search: ["a"] },
			{ fact: "From nowhere.", source: "S9" },
			{ fact: `ghp_${"a1B2c3D4".repeat(5)}`, source: "S1" },
		],
	})}\n\`\`\``;
	assert.deepEqual(
		factsOf(answer, new Set(["S1"]), 1).map((fact) => fact.fact),
		["Kept."],
	);
	assert.throws(() => factsOf("Sure! Here you go.", new Set(), 1), /JSON/);
});

test("what doesn't fit a night waits, and a lost answer is found again", () => {
	const message = (key: number): Message => ({
		session: "s",
		role: "person",
		at: key,
		text: "x".repeat(8000),
		key: `${key}`,
	});
	const many = Array.from({ length: 100 }, (_, i) => message(i));
	const made = chunks(many);
	assert.equal(made.length, CHUNKS);
	assert.ok(made.every((chunk) => chunk.length * 8000 <= CHUNK));

	const sent: Proposed = {
		id: "",
		path: "/projects/a.md",
		kind: "patch",
		title: "A",
		intent: "i",
		hash: "h",
		facts: [],
		status: "sending",
		at: 0,
	};
	const listed = { id: "p1", status: "submitted", intent: "i", paths: [sent.path] };
	assert.equal(reconciled([sent], [listed])[0]!.id, "p1");
	assert.deepEqual(reconciled([sent], []), []);
	const old = (status: string) => ({ ...sent, id: "p0", status });
	assert.equal(reconciled([old("rejected")], [])[0]!.status, "rejected");
	assert.equal(reconciled([old("submitted")], [])[0]!.status, "gone");
});
