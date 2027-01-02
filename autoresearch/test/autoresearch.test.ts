// The agent's tools and the loop: a real worker, real scripts and real repositories, and a model that answers what the
// tests say.

import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { closeSessions, eventually, script, type World, world } from "../../backgrounding/test/world.ts";
import { CodingToolsKind } from "../../node_modules/@earendil-works/pi-roam/plugins/tools/contract.ts";
import { Autoresearch } from "../contract.ts";
import { answerOf, attempt, PLUGIN, repositoryIn, session, start, TOOLS, waitFor } from "./world.ts";

let w: World;
before(async () => {
	w = await world([PLUGIN]);
});
after(() => w?.close());
afterEach(closeSessions);

type Steps = Parameters<typeof session>[1];

async function at(kind: "jj" | "git", steps: Steps) {
	const repo = repositoryIn(realpathSync(mkdtempSync(join(w.dir, `${kind}-`))), kind);
	const s = await session({ ...w, dir: repo.dir }, steps);
	/** The session's experiments, as the page gets them. */
	const experiments = () =>
		s.h.host.root(async (ctx) => {
			const held = await ctx.get(Autoresearch, { session: s.h.session });
			return eventually(() => held.experiments!.value ?? undefined, "the experiments");
		}, context);
	const press = (method: "pause" | "resume", more = 0) =>
		s.h.host.root(async (ctx) => {
			const held = await ctx.get(Autoresearch, { session: s.h.session });
			const { id } = (await eventually(() => held.experiments!.value ?? undefined, "the experiments")).at(-1)!;
			await (method === "pause" ? held.pause!({ id }, ctx) : held.resume!({ id, more }, ctx));
		}, context);
	const paused = (reason: string) =>
		eventually(async () => {
			const last = (await experiments()).at(-1);
			return last?.state === "paused" && last.reason === reason ? last : undefined;
		}, `the pause: ${reason}`);
	return { ...s, repo, experiments, press, paused };
}

const DONE = script(`return await ${TOOLS}finish({ reason: "No ideas left" });`);
const ok = fauxAssistantMessage("ok");

for (const kind of ["jj", "git"] as const) {
	test(`${kind}: what is better is committed, the rest is undone, and the agent goes on by itself`, async () => {
		const s = await at(kind, [
			script(start()),
			script(attempt(80, { why: "Less is\nless" })),
			script(attempt(90, { learned: "Less helps" })),
			ok,
			// Told to go on, twice.
			script(attempt(60)),
			ok,
			script(`await tools.write({ path: "broken", content: "" }); return await ${TOOLS}run({ what: "Break it" });`),
			DONE,
		]);
		await s.ask();
		const [started, first, second] = s.h.results().map(answerOf);
		assert.equal(started.baseline, 100);
		assert.equal(started.runsLeft, 30);
		assert.equal(started.branch, kind === "git" ? "autoresearch/make-it-small" : undefined);
		assert.deepEqual([first.result, first.value, first.best, first.sinceBaseline], ["kept", 80, 80, "-20%"]);
		assert.deepEqual([second.result, second.value, second.best], ["discarded", 90, 80]);
		assert.match(second.output, /METRIC bytes=90/);

		const told = await s.told(/^Go on with the experiment[\s\S]*Size 60/m);
		assert.match(told, /baseline 100 B, best 60 B \(-40%\)\. Runs: 3 done, 27 left/);
		assert.match(told, /1 kept 80 B: Size 80 \(learned: Less helps\)/);
		const [experiment] = await eventually(async () => {
			const now = await s.experiments();
			return now[0]?.state === "finished" ? now : undefined;
		}, "the end");
		assert.deepEqual([experiment!.reason, experiment!.note], ["done", "No ideas left"]);
		assert.deepEqual(
			experiment!.runs.map(({ result, value }) => [result, value]),
			[
				["baseline", 100],
				["kept", 80],
				["discarded", 90],
				["kept", 60],
				["failed", null],
			],
		);
		assert.match(experiment!.runs[4]!.problem, /exit code 3/);
		assert.deepEqual(s.repo.subjects(), ["Size 60", "Size 80", "base"]);
		assert.deepEqual([s.repo.read("size"), s.repo.read("junk"), s.repo.read("broken")], ["60", undefined, undefined]);
		const message =
			kind === "git"
				? s.repo.sh("git", "log", "-1", "--format=%B", "HEAD~1")
				: s.repo.sh("jj", "log", "--no-graph", "-r", "@--", "-T", "description");
		assert.equal(
			message,
			"Size 80\n\nLess is\nless\n\nbytes: 100 B to 80 B (-20%), -20% since the start.\nAutoresearch run 1: Make it small",
		);
		// Finished: nobody tells the agent anything more.
		await sleep(1000);
		assert.equal(s.heard.filter((text) => /Go on with the experiment/.test(text)).length, 2);
		assert.deepEqual(s.h.errors, []);
	});
}

test("nothing starts on uncommitted work, or with a script that fails or prints no number", async () => {
	const s = await at("jj", [
		script(`await tools.write({ path: "mine", content: "1" }); ${start()}`),
		script(`await tools.bash({ command: "jj commit -m mine" }); ${start({ script: "echo oops; exit 4" })}`),
		script(start({ script: "echo METRIC other=1" })),
		script(start({ script: "sleep 20", minutes: 0.02 })),
	]);
	await s.ask();
	const texts = s.h.results().map(({ text }) => text);
	assert.match(texts[0]!, /changes that aren't committed[\s\S]*A mine/);
	assert.match(texts[1]!, /exit code 4[\s\S]*oops/);
	assert.match(texts[2]!, /no line `METRIC bytes=<number>`/);
	assert.match(texts[3]!, /longer than 0.02 minutes/);
	assert.equal(s.repo.read("mine"), "1");
	assert.deepEqual(await s.experiments(), []);
	// No experiment, no loop.
	assert.equal(s.heard.length, 5);
});

test("a run needs an experiment and a change", async () => {
	const s = await at("jj", [
		script(attempt(5)),
		script(`await tools.bash({ command: "jj restore" }); ${start()}`),
		script(`return await ${TOOLS}run({ what: "Nothing" });`),
		DONE,
	]);
	await s.ask();
	const texts = s.h.results().map(({ text }) => text);
	assert.match(texts[0]!, /No experiment has been started/);
	assert.match(texts[2]!, /Nothing changed/);
});

test("it stops at the limit, and a person lets it go on with more", async () => {
	const s = await at("jj", [
		script(start({ maxRuns: 2 })),
		script(attempt(90)),
		script(attempt(80)),
		script(attempt(70)),
		ok,
	]);
	await s.ask();
	const results = s.h.results();
	assert.match(answerOf(results[2]).next, /paused: it has had all its runs/);
	assert.match(results[3]!.text, /paused: it has had all its runs/);
	await s.paused("limit");
	assert.equal(s.repo.read("size"), "70");
	await assert.rejects(s.press("resume"), /no runs left/);

	s.repo.sh("jj", "restore");
	s.respond([script(attempt(60)), DONE]);
	await s.press("resume", 5);
	await s.told(/Go on with the experiment[\s\S]*2 done, 5 left/);
	await eventually(async () => (await s.experiments())[0]!.state === "finished", "the end");
	assert.equal((await s.experiments())[0]!.maxRuns, 7);
	assert.deepEqual(s.repo.subjects(), ["Size 60", "Size 80", "Size 90", "base"]);
});

test("an agent that only talks is told to go on once, and then it is paused", async () => {
	const s = await at("jj", [script(start()), ok]);
	await s.ask();
	await s.paused("quiet");
	assert.equal(s.heard.filter((text) => /Go on with the experiment/.test(text)).length, 2);
});

test("Pause lets the run end, and no other begins", async () => {
	const go = join(w.dir, `go-${Math.random()}`);
	const s = await at("jj", [
		script(start({ script: `${waitFor(90, go)}; echo "METRIC bytes=$(cat size)"` })),
		script(attempt(90)),
		script(attempt(80)),
	]);
	const asked = s.ask();
	await eventually(async () => (await s.experiments()).length === 1, "the start");
	await eventually(() => s.repo.read("size") === "90", "the run");
	await s.press("pause");
	writeFileSync(go, "");
	await asked;
	const [experiment] = await s.experiments();
	assert.deepEqual([experiment!.state, experiment!.reason, experiment!.runs.length], ["paused", "person", 2]);
	assert.match(s.h.results().at(-1)!.text, /a person paused it/);
	assert.ok(!s.heard.some((text) => /Go on with/.test(text)));
});

test("Stop ends the script and pauses it, and nothing tells the agent to go on", async () => {
	const s = await at("jj", [
		script(start({ script: 'test "$(cat size)" = 100 || { sleep 4; touch survived; }; echo METRIC bytes=1' })),
		script(attempt(90)),
	]);
	void s.ask();
	await eventually(() => s.repo.read("size") === "90", "the run");
	await sleep(500);
	const { durable } = await s.h.harness(context);
	await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.abort(context);
	const experiment = await s.paused("stopped");
	assert.equal(experiment.runs.length, 1);
	await sleep(5000);
	assert.equal(s.repo.read("survived"), undefined);
	assert.ok(!s.heard.some((text) => /Go on with/.test(text)));
});

test("a failed turn pauses it, with what failed", async () => {
	const failing = fauxAssistantMessage("", { stopReason: "error", errorMessage: "invalid api key" });
	const s = await at("jj", [script(start()), failing]);
	await s.ask();
	const experiment = await s.paused("failed");
	assert.match(experiment.note, /invalid api key/);
});

test("another script begins with a new baseline, and with the runs that were left", async () => {
	const s = await at("jj", [
		script(start({ maxRuns: 3 })),
		script(attempt(90)),
		script(start({ maxRuns: 100, script: "echo METRIC bytes=7" })),
		DONE,
	]);
	await s.ask();
	const [first, second] = await s.experiments();
	assert.deepEqual([first!.state, first!.reason], ["finished", "replaced"]);
	assert.deepEqual([second!.replaces, second!.maxRuns, second!.runs[0]!.value], [true, 2, 7]);
});

test("a person's message during the experiment is answered, and then it goes on", async () => {
	const go = join(w.dir, `go-${Math.random()}`);
	const s = await at("jj", [
		script(start({ script: `${waitFor(90, go)}; echo "METRIC bytes=$(cat size)"` })),
		script(attempt(90)),
		ok,
		ok,
		script(attempt(80)),
		DONE,
	]);
	const asked = s.ask();
	await eventually(() => s.repo.read("size") === "90", "the run");
	const harness = await s.h.harness(context);
	const author = { kind: "person", person: "01900000-0000-7000-8000-000000000001", name: "Ann" } as never;
	await harness.submit(undefined, { text: "How is it?", requestId: "q", whenBusy: "followUp", author }, context);
	writeFileSync(go, "");
	await asked;
	await eventually(async () => (await s.experiments())[0]!.state === "finished", "the end");
	const order = s.heard.flatMap((text) => /How is it|Go on with the experiment/.exec(text)?.[0] ?? []);
	assert.deepEqual([...new Set(order)], ["How is it", "Go on with the experiment"]);
	assert.equal(s.repo.read("size"), "80");
});

test("a restart of Pi during a turn doesn't end the experiment", async () => {
	const s = await at("jj", [
		script(start()),
		async () => {
			await sleep(1500);
			return ok;
		},
		script(attempt(90)),
		DONE,
	] as Steps);
	void s.ask().catch(() => {});
	await eventually(async () => (await s.experiments()).length === 1, "the start");
	await s.h.restart(context);
	await eventually(async () => (await s.experiments())[0]?.state === "finished", "the end");
	assert.equal(s.repo.read("size"), "90");
});

test("without bash there are no experiments", async () => {
	const s = await at("jj", [script(start())]);
	await withoutBash(s.h.workspace);
	await s.ask();
	assert.match(s.h.results()[0]!.text, /no `bash` here/);
});

/** Switches `bash` off for the agents in `workspace`. */
async function withoutBash(workspace: WorkspaceId) {
	const by = { kind: "person", person: (await owner(w.server, context)).person } as const;
	await w.server.host.root(async (ctx) => {
		const input = { workspace, name: "No shell", input: { disabled: ["bash"] as ["bash"] }, by };
		await makeThing(await ctx.get(Things, {}), CodingToolsKind, input, ctx);
	}, context);
}
