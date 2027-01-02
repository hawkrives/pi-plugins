// Two machines' stores, and what each has after they sync, without a network between them.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetHost,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { Side } from "../shared.ts";
import { IdeasStore, serveStore } from "../store.ts";
import type { Answered, Asked } from "../synced.ts";
import { type Place, trade } from "../trade.ts";

/** One machine: its store, its clones and its list of owners. */
async function machine(side: Side, clones: Record<string, string>, t: TestContext) {
	const dir = await mkdtemp(join(tmpdir(), "pi-ideas-trade-"));
	const kept = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, "store.db"))), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store: kept,
		onError: (error) => assert.fail(error.kind),
	});
	await host.load(
		[{ name: "ideas", facet: defineFacet((each) => serveStore(each as FacetHost<PiRoamPrincipal>)) }],
		context,
	);
	const store = await host.get(IdeasStore, {}, context);
	t.after(async () => {
		await host.close(context);
		await kept.close(context);
		await rm(dir, { recursive: true, force: true });
	});
	const made = {
		store,
		clones,
		owners: ["github.com/ann"],
		terms: () => ({
			side,
			owners: [...made.owners],
			clones: Object.entries(made.clones).map(([path, project]) => ({ path, project })),
		}),
		add: async (title: string, sources: string[], session = "") =>
			(await store.add({ draft: { title, text: `Do ${title}.`, sources }, session, by: "Ann" }, context)).idea,
		read: async (idea: string) => (await store.read({ idea }, context))[0],
		edit: async (idea: string, change: { title?: string; text?: string; sources?: string[] }) => {
			const now = (await store.read({ idea }, context))[0]!;
			const draft = { title: now.title, text: now.text, sources: now.sources, ...change };
			await store.edit({ idea, revision: now.revision, draft }, context);
		},
		/** The ideas that wait for a choice, once there are `count`. */
		conflicts: async (count: number) => {
			const { items } = await store.conflicts.waiting.page({}, 10, context);
			assert.equal(items.length, count);
			return items;
		},
	};
	return made;
}

async function pair(t: TestContext) {
	const main = await machine("main", { "/home/ann/api": "github.com/ann/api" }, t);
	const mac = await machine(
		"other",
		{
			"/Users/a/api": "github.com/ann/api",
			"/Users/a/web": "github.com/ann/web",
			"/Users/a/job": "gitlab.com/work/job",
		},
		t,
	);
	let place: Place = { since: 0, run: "" };
	const pairing = {
		main,
		mac,
		run: "r1",
		/** Everything the Mac sent. */
		sent: [] as Asked[],
		answers: [] as Answered[],
		/** Loses the answer to the next message. */
		lose: false,
		sync: () =>
			trade(place, {
				terms: async () => mac.terms(),
				ask: (terms, skip) => mac.store.askMain({ terms, skip: [...skip] }, context),
				send: async (asked) => {
					pairing.sent.push(asked);
					const answered = await main.store.answerOther({ terms: main.terms(), run: pairing.run, asked }, context);
					if (pairing.lose) {
						pairing.lose = false;
						throw new Error("lost");
					}
					pairing.answers.push(answered);
					return answered;
				},
				take: async (terms, answered, told) => {
					await mac.store.takeAnswer({ terms, answered, told: [...told] }, context);
				},
				keep: async (next) => {
					place = next;
				},
			}),
		/** The Mac's list of owners changed: it asks for everything again. */
		again: () => {
			place = { since: 0, run: "" };
		},
	};
	return pairing;
}

test("ideas go both ways, each under its machine's own paths, and once", async (t) => {
	const { main, mac, sync, answers, sent } = await pair(t);
	const ours = await mac.add("From the Mac", ["/Users/a/web"], "mac-session");
	const theirs = await main.add("From main", ["/home/ann/api"]);
	await main.store.claim({ idea: theirs, session: "s", name: "Fix" }, context);
	assert.deepEqual(await sync(), []);
	// Not cloned at main: it goes by its name there.
	const there = (await main.read(ours))!;
	assert.deepEqual([there.sources, there.away, there.session], [["github.com/ann/web"], true, "mac-session"]);
	const here = (await mac.read(theirs))!;
	assert.deepEqual([here.sources, here.away, here.claim, here.claimAway], [["/Users/a/api"], true, "s", true]);

	// Nothing changed: one message, and it says nothing.
	const [messages, before] = [sent.length, answers.length];
	await sync();
	assert.equal(sent.length, messages + 1);
	assert.deepEqual([sent.at(-1)!.changes, answers[before]!.changes], [[], []]);
	assert.deepEqual([(await main.read(ours))!.revision, (await mac.read(theirs))!.revision], [1, 1]);

	// Cloned at main later, it has a path like any other.
	main.clones["/home/ann/web"] = "github.com/ann/web";
	await sync();
	assert.deepEqual((await main.read(ours))!.sources, ["/home/ann/web"]);
});

test("nothing leaves that no listed owner covers", async (t) => {
	const { main, mac, sync, sent } = await pair(t);
	await mac.add("Work thing", ["/Users/a/job"]);
	await mac.add("Both things", ["/Users/a/api", "/Users/a/job"]);
	const loose = await mac.add("Loose thing", []);
	await mac.add("Unknown thing", ["/Users/a/gone"]);
	await sync();
	assert.equal((await main.store.known({}, context)).length, 0);
	for (const word of ["thing", "/Users", "work", "job"]) assert.ok(!JSON.stringify(sent).includes(word), word);

	// One for no repository goes when it is ticked, and comes back when it is unticked.
	await mac.store.tick({ idea: loose, on: true }, context);
	await sync();
	assert.equal((await main.read(loose))!.title, "Loose thing");
	await mac.store.tick({ idea: loose, on: false }, context);
	await sync();
	assert.equal(await main.read(loose), undefined);
	assert.ok(await mac.read(loose));
});

test("main takes only what its own list covers", async (t) => {
	const { main, mac, sync } = await pair(t);
	main.owners = ["github.com/bob"];
	const idea = await mac.add("Retry", ["/Users/a/api"]);
	assert.deepEqual(await sync(), [idea]);
	assert.equal(await main.read(idea), undefined);
	// It goes as soon as main lists the owner.
	main.owners = ["github.com/ann"];
	assert.deepEqual(await sync(), []);
	assert.ok(await main.read(idea));
});

test("edits join, clash, and are settled at either machine", async (t) => {
	const { main, mac, sync } = await pair(t);
	const idea = await mac.add("Retry", ["/Users/a/api"]);
	await sync();
	await main.edit(idea, { title: "Retry the fetch" });
	await mac.edit(idea, { text: "Thrice." });
	await sync();
	for (const each of [main, mac]) {
		const now = (await each.read(idea))!;
		assert.deepEqual([now.title, now.text], ["Retry the fetch", "Thrice."]);
	}

	// Both texts: each keeps its own, however often they sync, and both say so.
	await main.edit(idea, { text: "Main's." });
	await mac.edit(idea, { text: "Mac's." });
	await sync();
	await sync();
	assert.deepEqual([(await main.read(idea))!.text, (await mac.read(idea))!.text], ["Main's.", "Mac's."]);
	const [atMac] = await mac.conflicts(1);
	const [atMain] = await main.conflicts(1);
	assert.deepEqual([atMac!.theirs.text, atMain!.theirs.text], ["Main's.", "Mac's."]);
	// The rest still goes across.
	await main.store.claim({ idea, session: "s", name: "Fix" }, context);
	await sync();
	assert.equal((await mac.read(idea))!.claim, "s");

	// Chosen at main, where its own words stay: the Mac hears of it.
	const choose = async (at: typeof main, side: Side, text: string, theirs: typeof atMac) => {
		const { title, sources, revision } = (await at.read(idea))!;
		const draft = { title, text, sources };
		await at.store.settle({ side, idea, revision, draft, theirs: theirs!.theirs }, context);
	};
	await choose(main, "main", "Main's.", atMain);
	await sync();
	assert.equal((await mac.read(idea))!.text, "Main's.");
	await mac.conflicts(0);
	await main.conflicts(0);

	// And once more, chosen at the Mac, as a third text.
	await main.edit(idea, { text: "Main's second." });
	await mac.edit(idea, { text: "Mac's second." });
	await sync();
	const [again] = await mac.conflicts(1);
	// What a person was shown is what they answer.
	await main.edit(idea, { text: "Main's third." });
	await sync();
	await assert.rejects(choose(mac, "other", "Both.", again), /changed since/);
	await choose(mac, "other", "Both.", (await mac.conflicts(1))[0]);
	await sync();
	assert.equal((await main.read(idea))!.text, "Both.");
	await main.conflicts(0);
});

test("a lost answer makes no second idea and no clash", async (t) => {
	const pairing = await pair(t);
	const { main, mac, sync } = pairing;
	const idea = await mac.add("Retry", ["/Users/a/api"]);
	pairing.lose = true;
	await assert.rejects(sync(), /lost/);
	assert.ok(await main.read(idea));
	// Changed again before the two speak: main has the first change, and nobody else's.
	await mac.edit(idea, { text: "Second." });
	await sync();
	assert.equal((await main.read(idea))!.text, "Second.");
	await mac.edit(idea, { text: "Third." });
	pairing.lose = true;
	await assert.rejects(sync(), /lost/);
	await mac.edit(idea, { text: "Fourth." });
	await sync();
	assert.deepEqual([(await main.read(idea))!.text, (await mac.read(idea))!.text], ["Fourth.", "Fourth."]);
	await mac.conflicts(0);
	assert.equal((await main.store.known({}, context)).length, 1);
});

test("an idea that moves to another owner leaves the other machine, and stays where it was moved", async (t) => {
	const { main, mac, sync, sent } = await pair(t);
	const [moved, changed, back] = [
		await mac.add("Moved", ["/Users/a/api"]),
		await mac.add("Changed", ["/Users/a/api"]),
		await main.add("Back", ["/home/ann/api"]),
	];
	await sync();
	main.clones["/home/ann/other"] = "github.com/bob/other";
	await mac.edit(moved, { sources: ["/Users/a/job"], text: "Secret." });
	await mac.edit(changed, { sources: ["/Users/a/job"] });
	// Changed at main meanwhile: that is no longer the Mac's to take away.
	await main.edit(changed, { text: "Main's." });
	await main.edit(back, { sources: ["/home/ann/other"] });
	await sync();
	assert.equal(await main.read(moved), undefined);
	assert.equal((await main.read(changed))!.text, "Main's.");
	assert.ok(await mac.read(moved));
	assert.equal(await mac.read(back), undefined);
	assert.ok(!JSON.stringify(sent).includes("Secret"));
	// Moved back, it is shared again.
	await mac.edit(moved, { sources: ["/Users/a/api"] });
	await sync();
	assert.equal((await main.read(moved))!.text, "Secret.");
});

test("an owner taken off the list, or a clone that is away, takes nothing away", async (t) => {
	const pairing = await pair(t);
	const { main, mac, sync, again } = pairing;
	const idea = await mac.add("Retry", ["/Users/a/api"]);
	await sync();
	const { clones } = mac;
	mac.clones = {};
	await sync();
	assert.ok(await main.read(idea));
	mac.clones = clones;
	mac.owners = [];
	await mac.edit(idea, { text: "Own." });
	again();
	await sync();
	assert.equal((await main.read(idea))!.text, "Do Retry.");
	await main.edit(idea, { title: "Retry it" });
	await sync();
	assert.equal((await mac.read(idea))!.title, "Retry");
	// Listed again, they join what each did meanwhile.
	mac.owners = ["github.com/ann"];
	again();
	await sync();
	for (const each of [main, mac]) {
		const now = (await each.read(idea))!;
		assert.deepEqual([now.title, now.text], ["Retry it", "Own."]);
	}
});

test("main lends an idea once, and only as the Mac knows it", async (t) => {
	const { main, mac, sync, answers } = await pair(t);
	const idea = await mac.add("Retry", ["/Users/a/api"]);
	await sync();
	const lend = (session: string, starting = false) =>
		main.store.lend(
			{ terms: main.terms(), idea, since: answers.at(-1)!.upTo, session, name: session, starting },
			context,
		);
	assert.match(await lend("a", true), /starting/);
	assert.equal(await lend("a"), "");
	assert.equal((await main.read(idea))!.claimAway, true);
	assert.match(await lend("b"), /changed|claimed/);
	// Main's own claims are looked after there, the Mac's aren't.
	assert.deepEqual(await main.store.claimants({}, context), []);
	await sync();
	assert.deepEqual([(await mac.read(idea))!.claim, (await mac.read(idea))!.claimAway], ["a", false]);
	assert.match(await lend("b"), /a has claimed/);
	await mac.store.started({ idea, revision: 1, task: "task" }, context);
	await sync();
	const started = (await main.read(idea))!;
	assert.deepEqual([started.state, started.task, started.taskAway, started.claim], ["started", "task", true, ""]);
	assert.match(await lend("a"), /isn't open/);
});

test("main restored from a backup, or many ideas at once, are told whole", async (t) => {
	const pairing = await pair(t);
	const { main, mac, sync, sent } = pairing;
	const text = "x".repeat(15_000);
	for (let n = 0; n < 60; n++) {
		const sources = ["/Users/a/api"];
		await mac.store.add({ draft: { title: `Mac ${n}`, text, sources }, session: "", by: "Ann" }, context);
		const there = { title: `Main ${n}`, text, sources: ["/home/ann/api"] };
		await main.store.add({ draft: there, session: "", by: "Ann" }, context);
	}
	await sync();
	assert.ok(sent.length > 3, "in several messages");
	assert.equal((await main.store.known({}, context)).length, 120);
	assert.equal((await mac.store.known({}, context)).length, 120);
	pairing.run = "r2";
	await sync();
	assert.equal((await mac.store.known({}, context)).length, 120);
	await mac.conflicts(0);
});

test("what the other machine sends is checked", async (t) => {
	const { main, mac, sync, sent } = await pair(t);
	await mac.add("Retry", ["/Users/a/api"]);
	await sync();
	const [good] = sent.find(({ changes }) => changes.length > 0)!.changes;
	for (const bad of [
		{ title: "Two\nlines" },
		{ text: "nul\0" },
		{ repos: ["/home/ann/api"] },
		{ repos: ["github.com/bob/x"] },
		{ title: " Spaced" },
	]) {
		const asked = { since: 0, run: "", changes: [{ ...good!, idea: "new", ...bad }], leaving: [], conflicts: [] };
		const { refused } = await main.store.answerOther({ terms: main.terms(), run: "r1", asked }, context);
		assert.deepEqual(refused, ["new"], JSON.stringify(bad));
	}
});
