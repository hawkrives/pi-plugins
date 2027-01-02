// Which comments are commands, and where 👀 belongs. Most cases are mosa's (rex-orca), ported with its code.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mrRef } from "../../shared/forge/refs.ts";
import { type Commands, orderIn } from "../commands.ts";
import { commentMark, type Reactions, showEyes } from "../eyes.ts";
import type { Memory } from "../memory.ts";
import { type Comment, type MrState, NOTHING_SEEN, type Writer } from "../state.ts";
import { newWatch, saw, timing, type Watch } from "../watch.ts";

const t = timing();
const ref = mrRef("github", "github.com", "o/r", 1);
const comment = (said: string, writer: Writer = "me", more: Partial<Comment> = {}): Comment => ({
	id: said,
	author: "me",
	writer,
	at: 1000,
	said,
	body: said,
	url: "u",
	...more,
});
const on: Commands = { on: true, prefix: "/mosa", since: 0, person: "p", name: "P" };
const look = (...comments: Comment[]): MrState => ({ ...NOTHING_SEEN, comments });
const read = (commands: Commands | undefined, watch: Watch, ...comments: Comment[]) =>
	saw(watch, look(...comments), 2000, t, commands);
const fresh = () => newWatch("s", "", ref, 0);

describe("a command", () => {
	test("is the person's own comment that starts with the prefix", () => {
		assert.equal(orderIn(comment("/mosa fix it\nand push"), "/mosa"), "fix it\nand push");
		for (const not of ["/mosafix", "/mosa", "/mosa   ", " /mosa go", "please /mosa go"]) {
			assert.equal(orderIn(comment(not), "/mosa"), undefined, not);
		}
		for (const writer of ["agent", "bot", "other"] as const) {
			assert.equal(orderIn(comment("/mosa go", writer), "/mosa"), undefined, writer);
		}
		assert.equal(orderIn(comment("/mosa go", "me", { edited: true }), "/mosa"), undefined);
	});

	test("is taken once, is no news besides, and its words aren't stored elsewhere", () => {
		const watch = read(on, fresh(), comment("/mosa go"), comment("hello"));
		assert.deepEqual(
			watch.orders?.map((order) => order.text),
			["go"],
		);
		assert.equal(watch.pending.length, 1);
		assert.ok(!JSON.stringify(watch.state).includes('"said"'));
		assert.equal(read(on, watch, comment("/mosa go"), comment("hello")).orders?.length, 1);
	});

	test("is an ordinary comment while commands are off", () => {
		const watch = read({ ...on, on: false }, fresh(), comment("/mosa go"));
		assert.equal(watch.orders, undefined);
		assert.deepEqual(
			watch.pending.map((e) => e.kind),
			["comment"],
		);
	});

	test("counts only from after the watch began and commands were turned on", () => {
		assert.equal(read({ ...on, since: 1001 }, fresh(), comment("/mosa go")).orders, undefined);
		assert.equal(read(on, newWatch("s", "", ref, 1001), comment("/mosa go")).orders, undefined);
	});

	test("is taken while muted, but not by one that only waits", () => {
		assert.equal(read(on, { ...fresh(), muted: true }, comment("/mosa go")).orders?.length, 1);
		assert.equal(read(on, { ...fresh(), untilMerged: true }, comment("/mosa go")).orders, undefined);
	});

	test("has its owner's MR looked at every minute, however quiet", () => {
		const quiet = saw(saw(fresh(), NOTHING_SEEN, 0, t, on), NOTHING_SEEN, 86_400_000, t, on);
		assert.equal(quiet.nextAt - 86_400_000, t.shortestWait);
	});
});

describe("👀", () => {
	const owned = (): Memory => ({ tasks: [], watches: [{ ...fresh(), lookedAt: 1 }] });
	const setup = (mine = true, alreadyOn = false) => {
		const done: string[] = [];
		const forge: Reactions = {
			eyes: async () => ({ id: "MR", mine, on: alreadyOn }),
			react: async (_ref, id, add) => void done.push(`${add ? "+" : "-"}${id}`),
		};
		return { done, forge };
	};
	const show = (memory: Memory, forge: Reactions, now: number, working: boolean | undefined, commands = true) =>
		showEyes(memory, commands, { working: async () => working }, forge, 1000 + now, t, (error) =>
			assert.fail(String(error)),
		);

	test("stays on a comment while the agent works, and goes once it has stopped", async () => {
		const memory = owned();
		const { done, forge } = setup(false);
		memory.marks = [commentMark(memory.watches[0]!, "c")];
		await show(memory, forge, 0, true);
		await show(memory, forge, 60_000, false);
		assert.deepEqual(done, ["+c"]);
		await show(memory, forge, 60_000 + t.peek, false);
		assert.deepEqual(done, ["+c", "-c"]);
		assert.ok(!memory.marks.some((mark) => mark.on === "comment"));
	});

	test("waits longer when the session can't be asked", async () => {
		const memory = owned();
		const { done, forge } = setup(false);
		memory.marks = [commentMark(memory.watches[0]!, "c")];
		await show(memory, forge, 0, undefined);
		await show(memory, forge, t.peek, undefined);
		assert.deepEqual(done, ["+c"]);
		await show(memory, forge, t.gone, undefined);
		assert.deepEqual(done, ["+c", "-c"]);
	});

	test("is on each MR of the person's that has an owner, and comes off with commands", async () => {
		const memory = owned();
		const { done, forge } = setup();
		await show(memory, forge, 0, false);
		await show(memory, forge, 1, false);
		assert.deepEqual(done, ["+MR"]);
		await show(memory, forge, 2, false, false);
		assert.deepEqual(done, ["+MR", "-MR"]);
		assert.deepEqual(memory.marks, []);
	});

	test("is left alone on another's MR, and where the person put it", async () => {
		for (const [mine, alreadyOn] of [
			[false, false],
			[true, true],
		] as const) {
			const memory = owned();
			const { done, forge } = setup(mine, alreadyOn);
			await show(memory, forge, 0, false);
			memory.watches = [];
			await show(memory, forge, 1, false);
			assert.deepEqual(done, []);
		}
	});
});
