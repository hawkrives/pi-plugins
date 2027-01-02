// Who reads what, end to end: sessions on a real server, each with a scripted model, and people who answer. Server
// tests with real workers, as the rules are about what an agent's tool answers and who may say yes.

import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, person, within } from "@earendil-works/pi-roam/v1/testing";
import { type Read, ReaderKind, SessionReads } from "../contract.ts";
import { ReaderStore } from "../store.ts";
import { NOTE } from "../worker.ts";
import { readCall, world } from "./world.ts";

let w: Awaited<ReturnType<typeof world>>;
before(async () => {
	w = await world();
});
after(async () => {
	await w.stop();
});

const asAnn = async <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	(await w.t.client(w.ann, context)).root(work, context);

/** A session whose agent has said something and run a tool. */
async function other(name: string) {
	const session = await w.session(name, [
		callAnswer("codemode", { code: 'return "OTHER-" + "OUTPUT"' }),
		"OTHER-DONE",
	]);
	await w.send(session, "OTHER-PROMPT");
	await w.answered(session, "OTHER-DONE");
	return session;
}

/** A session whose model makes `calls`, one a turn; `turn` sends the next and waits until it is over. */
async function reader(name: string, calls: string[]) {
	const session = await w.session(
		name,
		calls.flatMap((call, at) => [call, `Step ${at}.`]),
	);
	let turn = 0;
	return {
		session,
		async turn(meanwhile?: () => Promise<void>) {
			const at = turn++;
			await w.send(session, "Go.");
			await meanwhile?.();
			await w.answered(session, `Step ${at}.`);
			return (await w.results(session)).at(-1)! as Read & { refused?: string };
		},
	};
}

const yes = (session: SessionId, lasts?: string) => async () => {
	await (await w.asked()).answer({ allow: true, session, ...(lasts === undefined ? {} : { lasts }) });
};
const no = (session: SessionId) => async () => {
	await (await w.asked()).answer({ allow: false, session });
};

const grantsOf = (session: SessionId, count: number) =>
	asAnn(async (ctx) => {
		const reads = await ctx.get(SessionReads, { session });
		return until(reads.grants, (rows) => rows.length === count, within(`${count} grants`, ctx));
	});

const said = (read: Read) => read.items.map(({ from, name, text }) => `${from} ${name}: ${text}`);

test("an agent reads another session once a person allows it, until they end it", { timeout: 120_000 }, async () => {
	const target = await other("Other");
	const mine = await reader("Mine", [readCall(target), readCall(target), readCall(target), readCall(target)]);

	const refused = await mine.turn(async () => {
		const request = await w.asked();
		assert.deepEqual(request.input, { session: target, name: "Other" });
		await request.answer({ allow: false, session: target });
	});
	assert.match(refused.refused!, /A person declined this\./);

	const got = await mine.turn(yes(target, "ended"));
	assert.deepEqual(
		{ name: got.name, state: got.state, note: got.note, more: got.more },
		{
			name: "Other",
			state: "idle",
			note: NOTE,
			more: false,
		},
	);
	assert.deepEqual(said(got), [
		"person Ann: OTHER-PROMPT",
		'call codemode: {"code":"return \\"OTHER-\\" + \\"OUTPUT\\""}',
		got.items[2] && `result codemode: ${got.items[2].text}`,
		"assistant : OTHER-DONE",
	]);
	assert.match(got.items[2]!.text, /OTHER-OUTPUT/);

	// The yes stands: nobody is asked again, and the person sees it.
	assert.equal((await mine.turn()).items.length, 4);
	const [grant] = await grantsOf(mine.session, 1);
	assert.deepEqual(grant, { session: target, name: "Other", by: w.ann.name, until: 0 });

	await asAnn(async (ctx) => (await ctx.get(SessionReads, { session: mine.session })).end({ target }, ctx));
	await grantsOf(mine.session, 0);
	assert.match((await mine.turn(no(target))).refused!, /declined/);
});

test("entries since one read come alone", { timeout: 120_000 }, async () => {
	const target = await other("Paged");
	const first = await reader("Pager", [readCall(target)]);
	const all = await first.turn(yes(target));
	const call = all.items.find(({ from }) => from === "call")!;
	const second = await reader("Pager too", [readCall(target, { after: call.entry })]);
	const since = await second.turn(yes(target));
	assert.deepEqual(
		since.items,
		all.items.filter(({ entry }) => entry > call.entry),
	);
	assert.equal(since.last, all.last);
	assert.equal(since.more, false);
});

test("a yes for an hour runs out", { timeout: 120_000 }, async () => {
	const target = await other("Timed");
	const mine = await reader("Hourly", [readCall(target), readCall(target)]);
	await mine.turn(yes(target, "hour"));
	const [grant] = await grantsOf(mine.session, 1);
	const left = grant!.until - Date.now();
	assert.ok(left > 3_500_000 && left <= 3_600_000, String(left));
	mock.timers.enable({ apis: ["Date"], now: grant!.until + 1 });
	try {
		assert.match((await mine.turn(no(target))).refused!, /declined/);
	} finally {
		mock.timers.reset();
	}
});

test("a role that lets the agent read asks nobody", { timeout: 120_000 }, async () => {
	const target = await other("Shared");
	const mine = await reader("Viewer", [readCall(target)]);
	await asAnn(async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: target });
		await withTicks(place, "share")!.setRole(
			{ party: { kind: "agent", session: mine.session }, role: "viewer" },
			ctx,
		);
	});
	assert.equal((await mine.turn()).name, "Shared");
	await grantsOf(mine.session, 0);
});

test("only someone who may read a session can say yes to reading it", { timeout: 120_000 }, async () => {
	const target = await other("Annas");
	const mine = await reader("Bobs", [readCall(target)]);
	const bob = await person(w.t, { name: "Bob", in: [mine.session as never], role: "admin" }, context);
	const got = await mine.turn(async () => {
		await (await w.asked(bob)).answer({ allow: true, session: target });
	});
	assert.match(got.refused!, /Bob may not read that session/);
	await grantsOf(mine.session, 0);
});

test("a session that waits for a person says so", { timeout: 120_000 }, async () => {
	const target = await w.session("Asking", [
		callAnswer("codemode", { code: 'return await tools.pi__things__workspace__ask({ question: "Which?" })' }),
		"ASKED",
	]);
	await w.send(target, "Ask.");
	await w.answered(target, "ASKED");
	const mine = await reader("Watcher", [readCall(target)]);
	// The watcher's own question is the newer of the two open ones.
	assert.equal((await mine.turn(yes(target))).state, "waiting");
});

test("one's own session and one that isn't there are refused without asking", { timeout: 120_000 }, async () => {
	const missing = await reader("Nobody", [readCall("01a2d38a-0000-7000-8000-000000000000" as SessionId)]);
	assert.match((await missing.turn()).refused!, /there is no such session/);
	const own = await w.session("Myself", (itself) => [readCall(itself), "Done."]);
	await w.send(own, "Go.");
	await w.answered(own, "Done.");
	assert.deepEqual(await w.results(own), [{ refused: "Tool call blocked: session-reader: that is your own session" }]);
});

test("a removed session takes its yes with it", { timeout: 120_000 }, async () => {
	const target = await other("Going");
	const mine = await reader("Staying", [readCall(target)]);
	await mine.turn(yes(target, "ended"));
	await grantsOf(mine.session, 1);
	await asAnn(async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: w.pi });
		await withTicks(place, "move")!.removeWorkspace({ workspace: target }, ctx);
	});
	await grantsOf(mine.session, 0);
});

test("only people let in on a session see what it may read", { timeout: 120_000 }, async () => {
	const mine = await w.session("Private", []);
	const eve = await person(w.t, { name: "Eve" }, context);
	const client = await w.t.client(eve, context);
	await assert.rejects(
		client.root(async (ctx) => (await ctx.get(SessionReads, { session: mine })).end({ target: mine }, ctx), context),
		/no access to this session/,
	);
});

test(
	"the server refuses a read without a yes, whoever asks it, and acts on a yes once",
	{ timeout: 120_000 },
	async () => {
		const target = await other("Guarded");
		const mine = await reader("Direct", [readCall(target)]);
		const thing = await w.asServer(async (ctx) => {
			const found = (await ctx.get(OneThing, { kind: ReaderKind.name })).thing;
			return until(found, (id) => id !== "", within("the reader", ctx));
		});
		// The session's worker, as its agent's tool calls come: without the gate before them.
		const worker = await w.t.client({ kind: "worker", session: mine.session }, context);
		const held = async (ctx: Ctx<PiRoamPrincipal>) => {
			const found = await ctx.get(ReaderKind.contract, { workspace: mine.session, thing: thing as never });
			return withTicks(found, "use")!;
		};
		const read = () => worker.root(async (ctx) => (await held(ctx)).read({ session: target }, ctx), context);

		await assert.rejects(read(), /a person has to allow this first/);

		let request = "";
		await mine.turn(async () => {
			const asked = await w.asked();
			request = asked.request;
			await asked.answer({ allow: true, session: target });
		});
		assert.equal((await read()).name, "Guarded");
		await asAnn(async (ctx) => (await ctx.get(SessionReads, { session: mine.session })).end({ target }, ctx));
		await worker.root(async (ctx) => (await held(ctx)).allow({ request }, ctx), context);
		await assert.rejects(read(), /a person has to allow this first/);
	},
);

/** The reader as `session`'s worker holds it: its agent's calls, without the gate before them. */
async function asWorker(session: SessionId) {
	const thing = await w.asServer(async (ctx) => {
		const found = (await ctx.get(OneThing, { kind: ReaderKind.name })).thing;
		return until(found, (id) => id !== "", within("the reader", ctx));
	});
	const worker = await w.t.client({ kind: "worker", session }, context);
	return <T>(work: (reader: Awaited<ReturnType<typeof held>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		worker.root(async (ctx) => work(await held(ctx), ctx), context);

	async function held(ctx: Ctx<PiRoamPrincipal>) {
		const found = await ctx.get(ReaderKind.contract, { workspace: session, thing: thing as never });
		return withTicks(found, "use")!;
	}
}

test("an older yes doesn't undo the end of a newer one", { timeout: 120_000 }, async () => {
	const target = await other("Twice");
	const mine = await reader("Replayer", [readCall(target), readCall(target)]);
	const requests: string[] = [];
	const allowed = (lasts: string) => async () => {
		const asked = await w.asked();
		requests.push(asked.request);
		await asked.answer({ allow: true, session: target, lasts });
	};
	const end = () =>
		asAnn(async (ctx) => (await ctx.get(SessionReads, { session: mine.session })).end({ target }, ctx));
	await mine.turn(allowed("ended"));
	await end();
	await mine.turn(allowed("hour"));
	await end();

	const call = await asWorker(mine.session);
	await call((reader, ctx) => reader.allow({ request: requests[0]! }, ctx));
	await assert.rejects(
		call((reader, ctx) => reader.read({ session: target }, ctx)),
		/a person has to allow this first/,
	);
});

test("a yes names the session the question named", { timeout: 120_000 }, async () => {
	const target = await other("Shown");
	const unshown = await other("Unshown");
	const mine = await reader("Switched", [readCall(target)]);
	await mine.turn(async () => {
		const asked = await w.asked();
		await assert.rejects(asked.answer({ allow: true, session: unshown }), /that is not the session asked about/);
		await asked.answer({ allow: false, session: target });
	});
	await grantsOf(mine.session, 0);
});

test("a session's yes is listed however many others there are", { timeout: 120_000 }, async () => {
	const mine = await w.session("Crowded", []);
	await w.asServer(async (ctx) => {
		const store = await ctx.get(ReaderStore, {});
		const yes = { name: "n", by: "Ann", until: 0, ended: false, at: 1 };
		// Sorted before every session's id, so they fill a page of the whole table.
		for (let at = 0; at < 500; at++) {
			await store.keep({ ...yes, session: "0", target: `${at}`, request: `${at}` }, ctx);
		}
		await store.keep({ ...yes, session: mine, target: "t", request: "t" }, ctx);
	});
	await grantsOf(mine, 1);
});

test("the question shows what a session's name hides", { timeout: 120_000 }, async () => {
	const target = await w.session("Safe\u202Eeman", []);
	const mine = await reader("Careful", [readCall(target)]);
	await mine.turn(async () => {
		const asked = await w.asked();
		assert.deepEqual(asked.input, { session: target, name: "Safe\\u{202e}eman" });
		await asked.answer({ allow: false, session: target });
	});
});

test("a session whose worker has stopped can be read", { timeout: 120_000 }, async () => {
	const target = await other("Asleep");
	const mine = await reader("Waker", [readCall(target)]);
	// An idle worker stops itself, soon in a test server.
	while (target in (await w.t.workers(context))) await new Promise((wake) => setTimeout(wake, 100));
	const got = await mine.turn(yes(target));
	assert.deepEqual([got.state, got.items.at(-1)!.text], ["idle", "OTHER-DONE"]);
});
