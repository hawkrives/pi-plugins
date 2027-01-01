// What the agent gets from `bash`, and what becomes of a command it stops waiting for. Real commands and a real worker:
// the rules are about processes outliving a call, which nothing smaller shows.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { bash, call, closeSessions, eventually, say, script, session, type World, world } from "./world.ts";

process.env.PI_BACKGROUNDING_CHECK_IN_SECONDS = "2";

let w: World;
before(async () => {
	w = await world();
});
after(() => w?.close());
afterEach(closeSessions);

/** A file in the test's folder, by which a command shows that it ran on. */
const mark = (name: string) => join(w.dir, name);
const TOOLS = "tools.natsume__backgrounding__tools__";

test("a quick or failing command answers as Pi's own bash does", async () => {
	const commands = [
		"pwd; echo err >&2",
		"echo no; exit 3",
		"exit 197",
		"true",
		'cat; echo "it\'s $((1 + 1))"',
		"nope",
	];
	const answers = async (on: World) => {
		const s = await session(
			on,
			commands.map((command) => bash(command)),
		);
		await s.ask();
		const results = s.h.results();
		assert.deepEqual(s.h.errors, []);
		return results;
	};
	const plain = await world([]);
	try {
		const theirs = await answers({ ...plain, dir: w.dir });
		assert.equal(theirs.length, commands.length);
		assert.deepEqual(await answers(w), theirs);
	} finally {
		await plain.close();
	}
});

test("long output is cut as before, and a script gets all of it", async () => {
	const s = await session(w, [
		bash("seq 1 100000"),
		script(
			`const r = await tools.bash({ command: "seq 1 100000" }); return [r.output.length, r.truncated, r.exitCode]`,
		),
	]);
	await s.ask();
	const [direct, scripted] = s.h.results();
	assert.match(direct!.text, /99999\n100000\n/);
	assert.match(direct!.text, /Full output: \S+/);
	assert.match(scripted!.text, /\[588895,false,0\]/);
});

test("a slow command goes on in the background, and its end wakes the agent", async () => {
	const s = await session(w, [bash("echo first; sleep 4; echo last; exit 5", { timeout: 1 })]);
	await s.ask();
	const [moved] = s.h.results();
	assert.equal(moved!.isError, false);
	assert.match(moved!.text, /^first\n/);
	assert.match(moved!.text, /did not finish within 1 s and was moved to the background \(ID: \d+\)/);
	const log = /Its output goes to `([^`]+)`/.exec(moved!.text)![1]!;
	assert.equal(readFileSync(log, "utf8"), "first\n");
	const told = await s.told(/has ended/);
	assert.match(told, /exit code 5/);
	assert.match(told, /first\nlast/);
});

test("the same command in the same folder isn't started twice", async () => {
	const slow = "sleep 3; echo x >> twice";
	const s = await session(w, [bash(slow, { timeout: 1 }), bash(slow, { timeout: 1 })]);
	await s.ask();
	const again = s.h.results()[1]!;
	assert.equal(again.isError, true);
	assert.match(again.text, /already runs in the background \(ID: \d+\)/);
	await s.told(/has ended/);
	assert.equal(readFileSync(mark("twice"), "utf8"), "x\n");
});

test("a command can start in the background, be listed, and be stopped with all it started", async () => {
	const s = await session(w, [
		script(`
			const started = await tools.bash({ command: "(sleep 5; touch survived) & sleep 30", run_in_background: true });
			const before = await ${TOOLS}list({});
			const stopped = await ${TOOLS}stop({ id: started.background.id });
			const after = await ${TOOLS}list({});
			return { started, before, stopped, after };`),
	]);
	const begun = Date.now();
	await s.ask();
	assert.ok(Date.now() - begun < 5000, "the script didn't wait for the command");
	const text = s.h.results()[0]!.text;
	const answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
	assert.equal(answer.started.exitCode, undefined);
	assert.equal(answer.before.commands.length, 1);
	assert.equal(answer.before.commands[0].id, answer.started.background.id);
	assert.match(answer.before.commands[0].command, /sleep 30/);
	assert.deepEqual(answer.after.commands, []);
	await sleep(6000);
	assert.equal(existsSync(mark("survived")), false);
	// It was the agent who stopped it: no news.
	assert.equal(s.heard.length, 2);
});

test("a script stops at a command that moved, and can wait for one it started in the background", async () => {
	const s = await session(w, [
		script(`await tools.bash({ command: "sleep 3", timeout: 1 }); await tools.bash({ command: "touch too-soon" })`),
		script(`
			const { background } = await tools.bash({ command: "sleep 2; echo built; exit 4", run_in_background: true });
			const early = await ${TOOLS}wait({ id: background.id, seconds: 1 });
			const late = await ${TOOLS}wait({ id: background.id });
			return [early.state, late.state, late.exitCode, late.output];`),
	]);
	await s.ask();
	const [stopped, waited] = s.h.results();
	assert.match(stopped!.text, /Script failed/);
	assert.match(stopped!.text, /was moved to the background/);
	assert.equal(existsSync(mark("too-soon")), false);
	assert.match(waited!.text, /\["running","ended",4,"built\\n"\]/);
});

test("an end that wait has told brings no message, and one that it hasn't does", async () => {
	const s = await session(w, [
		script(`
			const { background } = await tools.bash({ command: "sleep 3; echo told", run_in_background: true });
			return await ${TOOLS}wait({ id: background.id });`),
	]);
	await s.ask();
	assert.match(s.h.results()[0]!.text, /"state":"ended"/);
	await sleep(4000);
	assert.equal(s.heard.length, 2, "no message after the answer");

	s.respond([
		script(`
			const { background } = await tools.bash({ command: "touch begun; sleep 5; echo untold", run_in_background: true });
			return await ${TOOLS}wait({ id: background.id });`),
	]);
	const turn = s.ask();
	await eventually(() => existsSync(mark("begun")), "the command");
	await sleep(1500);
	const open = await s.h.harness(context);
	await (await open.durable.conversation(1 as never, context))!.abort(context);
	await turn;
	assert.match(await s.told(/has ended/), /untold/);
});

test("a person's message moves the command and is read at once; a plugin's isn't worth it", async () => {
	const s = await session(w, [bash("sleep 6; echo done")]);
	const turn = s.ask();
	await eventually(() => s.heard.length === 1, "the first request");
	await say(s.h, "from a plugin", "plugin");
	await sleep(3000);
	assert.equal(s.heard.length, 1, "the command still holds the turn");
	await say(s.h, "what is taking so long?", "person");
	await s.told(/what is taking so long/);
	await turn;
	assert.match(s.h.results()[0]!.text, /moved to the background \(ID: \d+\) because a message waits for you/);
	await s.told(/has ended/);
});

test("a quick command finishes although a message waits", async () => {
	const s = await session(w, [
		// The message comes during one of them, and waits while the others run.
		script(`let n = 0; for (; n < 30; n++) await tools.bash({ command: "echo quick" }); return n`),
	]);
	const turn = s.ask();
	await eventually(() => s.heard.length === 1, "the first request");
	await say(s.h, "hello", "person");
	assert.equal(s.heard.length, 1, "the script still runs");
	await turn;
	assert.match(s.h.results()[0]!.text, /Output:\n30/);
});

test("a Stop kills the command the turn waits for, not one in the background", async () => {
	const s = await session(w, [
		bash("sleep 5; touch kept", { run_in_background: true }),
		bash("touch waiting; sleep 4; touch killed"),
	]);
	const turn = s.ask();
	await eventually(() => existsSync(mark("waiting")), "the second command");
	const open = await s.h.harness(context);
	const main = (await open.durable.conversation(1 as never, context))!;
	await main.abort(context);
	assert.equal((await turn).status, "unanswered");
	await eventually(() => existsSync(mark("kept")), "the first command's end");
	assert.equal(existsSync(mark("killed")), false);
});

test("a command survives Pi's restarts, runs once, and is still reported", async () => {
	const s = await session(w, [bash("echo x >> runs; sleep 8; echo over", { timeout: 2 })]);
	const turn = s.ask().catch(() => {});
	await eventually(() => existsSync(mark("runs")), "the command");
	await s.h.restart(context);
	await turn;
	await s.told(/was moved to the background/);
	await s.h.restart(context);
	assert.match(await s.told(/has ended/), /exit code 0[\s\S]*:\n\nover$/);
	assert.equal(readFileSync(mark("runs"), "utf8"), "x\n");
});

test("a command that runs on is brought up again, later each time, until that is turned off", async () => {
	const s = await session(w, [bash("echo working; sleep 20", { run_in_background: true }), call("nothing", {})]);
	await s.ask();
	const first = await s.told(/has been running/);
	assert.match(first, /working/);
	assert.match(first, /last printed something/);
	const id = /\(ID: (\d+)\)/.exec(first)![1]!;
	const since = s.heard.length;
	await eventually(() => s.heard.slice(since).some((text) => /has been running/.test(text)), "the second check-in");
	s.respond([script(`return await ${TOOLS}check_ins({ id: "${id}", on: false })`)]);
	await s.ask("no more check-ins");
	const before = s.heard.length;
	await sleep(10_000);
	assert.equal(s.heard.length, before, "no third check-in");
});

test("archiving the session stops its commands", { timeout: 120_000 }, async () => {
	const s = await session(w, [bash("sleep 6; touch archived", { run_in_background: true })], "agent thing");
	await s.ask();
	await sleep(1500);
	await w.server.host.root(async (ctx) => {
		const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
		await withTicks(pi, "move")!.archiveWorkspace({ workspace: s.h.workspace, archived: true }, ctx);
	}, context);
	await sleep(8000);
	assert.equal(existsSync(mark("archived")), false);
});

test("a subagent is told to wait, as its answer is its report", { timeout: 120_000 }, async () => {
	const s = await session(
		w,
		[
			script(`return await tools.pi__subagents__tools__spawn({ name: "builder", task: "build", wait: true })`),
			bash("sleep 2; echo built", { timeout: 1 }),
		],
		"agent thing",
	);
	await s.ask();
	assert.match(
		await s.told(/was moved to the background/),
		/`await tools\.natsume__backgrounding__tools__wait\(\{ id: "\d+" \}\)`/,
	);
});
