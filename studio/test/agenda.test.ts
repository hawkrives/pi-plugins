// What stands where at Home, and which of the last things show.
import assert from "node:assert/strict";
import { it } from "node:test";
import { agenda, type Entry, fewOf, GROUPS, type Made, type Sat } from "../agenda.ts";
import type { Mood } from "../creature.tsx";
import type { HomeRow } from "../home-rows.ts";
import { follows, placed, type Shown } from "../home-still.ts";

const sat = (id: string, mood: Mood, at = 1): Sat => ({ id, name: id, mood, at });
const row = (id: string, when: HomeRow["when"], more: Partial<HomeRow> = {}): HomeRow => ({
	...{ id, name: id, when, at: 1, Icon: () => null, href: `/${id}` },
	...more,
});
const NOBODY = new Map<string, string>();
const home = (
	sessions: readonly Sat[],
	rows: readonly HomeRow[] = [],
	asking: ReadonlyMap<string, string> = NOBODY,
	things: readonly Made[] = [],
) => {
	const groups = agenda({ sessions, asking, things, given: rows.map((each) => ({ source: "a", row: each })) });
	return { groups, names: Object.fromEntries(GROUPS.map((group) => [group, groups[group].map(({ name }) => name)])) };
};

it("puts what waits first, by what a session is at and asks", () => {
	const all = [sat("sleeps", "asleep"), sat("fails", "failed", 2), sat("runs", "working"), sat("asks", "asleep", 3)];
	const { groups, names } = home(all, [], new Map([["asks", "Which day?"]]));
	assert.deepEqual(names, { needs: ["asks", "fails"], now: ["runs"], next: [], last: ["sleeps"] });
	assert.equal(groups.needs[0]?.line, "Which day?");
	assert.equal(groups.needs[1]?.says, "fails", "its last words say why");
});

it("has another plugin's rows where they say, beside the sessions", () => {
	const { groups, names } = home(
		[sat("run", "asleep", 9)],
		[row("Rust", "next", { line: "3 reviews due" }), row("Go", "last")],
	);
	assert.deepEqual(names, { needs: [], now: [], next: ["Rust"], last: ["run", "Go"] });
	assert.equal(groups.next[0]?.line, "3 reviews due");
});

it("keeps what comes next in its order, and leaves out what nobody ever touched", () => {
	const { names } = home(
		[],
		[row("evening", "next", { at: 9 }), row("noon", "next", { at: 5 }), row("new", "last", { at: 0 })],
	);
	assert.deepEqual(names, { needs: [], now: [], next: ["noon", "evening"], last: [] });
});

it("leaves room for other kinds among the last things, and fills up with one where there is no other", () => {
	const of = (kind: string, count: number) =>
		Array.from({ length: count }, (_, at) => ({ key: `${kind}${at}`, kind }) as Entry);
	const keys = (entries: readonly Entry[]) => entries.map(({ key }) => key);
	const all = [...of("session", 6), ...of("board", 1), ...of("topic", 2)];
	assert.deepEqual(keys(fewOf(all, 5, 3)), ["session0", "session1", "session2", "board0", "topic0"]);
	assert.equal(fewOf(of("session", 9), 5, 3).length, 5);
	assert.equal(fewOf(of("session", 2), 5, 3).length, 2);
});

it("keeps every row in its place under a person's hand, with what it says now", () => {
	const shown = (sessions: readonly Sat[], asking = NOBODY): Shown =>
		GROUPS.flatMap((group) => {
			const entries = home(sessions, [], asking).groups[group];
			return entries.length === 0 ? [] : [{ group, entries }];
		});
	const names = (all: Shown) => all.map(({ group, entries }) => [group, ...entries.map(({ name }) => name)]);
	const [one, two] = [sat("one", "asleep", 3), sat("two", "asleep", 2)];
	const stood = shown([one, two]);
	// One that asks now, and one that came: neither moves what stands there.
	const now = shown([one, two, sat("new", "asleep", 4)], new Map([["two", "Which day?"]]));
	assert.equal(follows(now, stood), false);
	assert.deepEqual(names(placed(now, stood)), [["last", "one", "two"]]);
	assert.equal(placed(now, stood)[0]?.entries[1]?.line, "Which day?");
	// What only follows under the last row pushes nothing.
	assert.deepEqual(names(placed(shown([one, two, sat("old", "asleep")]), stood)), [["last", "one", "two", "old"]]);
	// A second group gives the first its name, over its rows.
	assert.equal(follows([...stood, { group: "next", entries: [] }], stood), false);
});
