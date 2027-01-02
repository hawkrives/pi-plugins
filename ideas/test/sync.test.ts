// Two real Pis that sync over HTTP.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { conversationOf } from "../../tasks/test/sessions.ts";
import type { Idea } from "../contract.ts";
import { cloneOf, type Ideas, type Machine, twoPis } from "./pair.ts";

// Only what a test asks for syncs: what it finds is never the loop's doing.
process.env.PI_IDEAS_SYNC_MS = "3600000";
process.env.PI_IDEAS_SOON_MS = "3600000";

const ANN = "github.com/ann";

/** The open idea titled `title`, once it is as `ready` wants it; one that has `started`. */
async function shown(
	ideas: Ideas,
	title: string,
	ctx: Ctx<PiRoamPrincipal>,
	ready: (idea: Idea) => boolean = () => true,
	list: "open" | "ended" = "open",
) {
	const has = (rows: readonly Idea[]) => rows.find((row) => row.title === title && ready(row));
	return has(await until(ideas[list], (rows) => has(rows) !== undefined, within(title, ctx)))!;
}

/** Lists `owners` after looking at what would go; those ideas' titles. */
async function share(ideas: Ideas, owners: string[], ctx: Ctx<PiRoamPrincipal>): Promise<string[]> {
	const would = await ideas.wouldShare({ owners }, ctx);
	await ideas.share({ owners, seen: would.ideas.map(({ idea }) => idea) }, ctx);
	return would.ideas.map(({ title }) => title);
}

const address = ({ server }: Machine) => `http://127.0.0.1:${server.port}`;

test("two Pis sync the ideas of the owners they list, and start one only once", { timeout: 90_000 }, async () => {
	await twoPis(async (main, mac, ctx) => {
		const api = [main, mac].map(({ dir }) => cloneOf(dir, "github.com/Ann/api")) as [string, string];
		const job = cloneOf(mac.dir, "gitlab.com/work/job");
		const retry = { title: "Retry the fetch", text: "Retry it.", sources: [api[1]] };
		const { idea } = await mac.ideas.add(retry, ctx.mac);
		await mac.ideas.add({ title: "Work secret", text: "Do it.", sources: [job] }, ctx.mac);

		// Nothing goes before an owner is listed, and a whole forge is no owner.
		const { token } = await main.ideas.letIn({}, ctx.main);
		await assert.rejects(mac.ideas.connect({ address: "http://example.com", token }, ctx.mac), /https/);
		await mac.ideas.connect({ address: address(main), token }, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);
		await assert.rejects(mac.ideas.wouldShare({ owners: ["github.com"] }, ctx.mac), /no owner/);
		// What wasn't shown doesn't go.
		await assert.rejects(mac.ideas.share({ owners: [ANN], seen: [] }, ctx.mac), /More ideas/);
		assert.deepEqual(await share(mac.ideas, ["https://github.com/Ann/"], ctx.mac), ["Retry the fetch"]);
		assert.deepEqual(await share(main.ideas, [ANN], ctx.main), []);

		await mac.ideas.syncNow({}, ctx.mac);
		const there = await shown(main.ideas, "Retry the fetch", ctx.main);
		assert.deepEqual([there.idea, there.sources, there.away], [idea, [api[0]], true]);
		const all = await until(main.ideas.open, (rows) => rows.length > 0, within("the ideas", ctx.main));
		assert.ok(!JSON.stringify(all).includes("secret"));
		const status = await until(mac.ideas.sync, ({ lastAt }) => lastAt > 0, within("the sync", ctx.mac));
		assert.deepEqual([status.side, status.problem, status.owners, status.refused], ["other", "", [ANN], 0]);

		// Changed there, the Mac starts only what the person has read.
		await main.ideas.edit({ idea, revision: 1, title: retry.title, text: "Thrice.", sources: [api[0]] }, ctx.main);
		await assert.rejects(mac.ideas.start({ idea, revision: 1 }, ctx.mac), /changed since/);
		const now = await shown(mac.ideas, retry.title, ctx.mac, ({ text }) => text === "Thrice.");
		// A start that fails gives the idea back.
		await mac.tasks.configure(
			{ roots: [`${mac.dir}/clones`], folder: `${job}/AGENTS.md/tasks`, bookmark: "task/{task}" },
			ctx.mac,
		);
		await assert.rejects(mac.ideas.start({ idea, revision: now.revision }, ctx.mac));
		await mac.ideas.syncNow({}, ctx.mac);
		await shown(main.ideas, retry.title, ctx.main, ({ claim }) => claim === "");
		await mac.tasks.configure(
			{ roots: [`${mac.dir}/clones`], folder: `${mac.dir}/tasks`, bookmark: "task/{task}" },
			ctx.mac,
		);

		const { session } = await mac.ideas.start({ idea, revision: now.revision }, ctx.mac);
		// Until it hears that the task is there, main holds the idea for the Mac.
		await assert.rejects(main.ideas.start({ idea, revision: 2 }, ctx.main), /claimed this idea|isn't open/);
		await mac.ideas.syncNow({}, ctx.mac);
		const started = await shown(main.ideas, retry.title, ctx.main, ({ state }) => state === "started", "ended");
		assert.deepEqual([started.task, started.taskAway], [session, true]);
	});
});

test("without an answer the Mac goes on alone, and says so", { timeout: 90_000 }, async () => {
	await twoPis(async (main, mac, ctx) => {
		const api = cloneOf(mac.dir, "github.com/ann/api");
		await share(mac.ideas, [ANN], ctx.mac);
		await share(main.ideas, [ANN], ctx.main);
		const { token } = await main.ideas.letIn({}, ctx.main);
		await mac.ideas.connect({ address: address(main), token }, ctx.mac);
		const add = (title: string) => mac.ideas.add({ title, text: "Do it.", sources: [api] }, ctx.mac);
		const { idea } = await add("First");
		await mac.ideas.syncNow({}, ctx.mac);
		// Not cloned at main: it can be read there, and not started.
		const there = await shown(main.ideas, "First", ctx.main);
		assert.deepEqual(there.sources, ["github.com/ann/api"]);
		await assert.rejects(main.ideas.start({ idea, revision: 1 }, ctx.main), /isn't cloned/);
		const edit = { idea, revision: 1, title: "First", text: "Do it well.", sources: there.sources };
		await main.ideas.edit(edit, ctx.main);

		// Another token ends the old one.
		await main.ideas.letIn({}, ctx.main);
		await mac.ideas.syncNow({}, ctx.mac);
		const problem = (wanted: RegExp) =>
			until(mac.ideas.sync, (now) => wanted.test(now.problem), within("the problem", ctx.mac));
		await problem(/doesn't know this token/);
		const second = await add("Second");
		await assert.rejects(mac.ideas.start({ idea: second.idea, revision: 1 }, ctx.mac), /gave no answer/);
		await mac.ideas.start({ idea: second.idea, revision: 1, anyway: true }, ctx.mac);

		// Main stops letting anyone in; then it is gone.
		await main.ideas.disconnect({}, ctx.main);
		await mac.ideas.syncNow({}, ctx.mac);
		await problem(/doesn't know this token/);
		await mac.ideas.connect({ address: "http://127.0.0.1:9", token }, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);
		await problem(/can't be reached/);

		// Paired again, each hears what the other did meanwhile.
		const again = await main.ideas.letIn({}, ctx.main);
		await mac.ideas.connect({ address: address(main), token: again.token }, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);
		await problem(/^$/);
		assert.equal((await shown(mac.ideas, "First", ctx.mac, ({ text }) => text === "Do it well.")).idea, idea);
		await shown(main.ideas, "Second", ctx.main, ({ state }) => state === "started", "ended");
	});
});

test("two versions wait for a choice at either Pi, and can't start", { timeout: 90_000 }, async () => {
	await twoPis(async (main, mac, ctx) => {
		const [there, here] = [main, mac].map(({ dir }) => cloneOf(dir, "github.com/ann/api")) as [string, string];
		await share(mac.ideas, [ANN], ctx.mac);
		await share(main.ideas, [ANN], ctx.main);
		const { token } = await main.ideas.letIn({}, ctx.main);
		await mac.ideas.connect({ address: address(main), token }, ctx.mac);
		const { idea } = await mac.ideas.add({ title: "Retry", text: "Retry it.", sources: [here] }, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);
		await shown(main.ideas, "Retry", ctx.main);
		await main.ideas.edit({ idea, revision: 1, title: "Retry", text: "Main's.", sources: [there] }, ctx.main);
		await mac.ideas.edit({ idea, revision: 1, title: "Retry", text: "Mac's.", sources: [here] }, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);
		await mac.ideas.syncNow({}, ctx.mac);

		const one = (rows: readonly unknown[]) => rows.length === 1;
		const [atMac] = await until(mac.ideas.conflicts, one, within("a choice", ctx.mac));
		const [atMain] = await until(main.ideas.conflicts, one, within("a choice", ctx.main));
		assert.deepEqual([atMac!.theirs.text, atMain!.theirs.text], ["Main's.", "Mac's."]);
		await assert.rejects(main.ideas.start({ idea, revision: 2 }, ctx.main), /two versions/);
		await assert.rejects(mac.ideas.start({ idea, revision: 2 }, ctx.mac), /two versions/);

		// The Mac's words are chosen at main, by the project's name: main has its own path for it.
		const { theirs } = atMain!;
		const draft = { title: theirs.title, text: theirs.text, sources: theirs.repos };
		await main.ideas.settle({ idea, revision: 2, ...draft, theirs }, ctx.main);
		const chosen = await shown(main.ideas, "Retry", ctx.main, ({ text }) => text === "Mac's.");
		assert.deepEqual(chosen.sources, [there]);
		await mac.ideas.syncNow({}, ctx.mac);
		await until(mac.ideas.conflicts, (rows) => rows.length === 0, within("no choice", ctx.mac));
		await until(main.ideas.conflicts, (rows) => rows.length === 0, within("no choice", ctx.main));

		// A change on the Mac goes by itself.
		process.env.PI_IDEAS_SOON_MS = "10";
		try {
			await mac.ideas.add({ title: "By itself", text: "Do it.", sources: [here] }, ctx.mac);
			await shown(main.ideas, "By itself", ctx.main);
		} finally {
			process.env.PI_IDEAS_SOON_MS = "3600000";
		}
	});
});

test("an agent's claim is asked of main, or said to be unconfirmed", { timeout: 90_000 }, async () => {
	await twoPis(async (main, mac, ctx) => {
		const api = cloneOf(mac.dir, "github.com/ann/api");
		await share(mac.ideas, [ANN], ctx.mac);
		await share(main.ideas, [ANN], ctx.main);
		const { token } = await main.ideas.letIn({}, ctx.main);
		await mac.ideas.connect({ address: address(main), token }, ctx.mac);
		for (const title of ["First", "Second"]) {
			await mac.ideas.add({ title, text: "Do it.", sources: [api] }, ctx.mac);
		}
		const claim = (title: string) =>
			callAnswer("codemode", {
				code: `const { ideas } = await tools.natsume__ideas__ideas__list({});
					const { idea } = ideas.find((each) => each.title === "${title}");
					const { unconfirmed } = await tools.natsume__ideas__ideas__claim({ idea });
					return "${title} unconfirmed: " + unconfirmed;`,
			});
		const pi = await mac.server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
		const script = [claim("First"), "Step 0.", claim("Second"), "Step 1."];
		const provider = await testModelProvider(mac.server, { workspace: pi, by: mac.person, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const { session } = await mac.tasks.create({ name: "Boss", prompt: "", sources: [api] }, ctx.mac);
		const feed = withTicks(await conversationOf(session, ctx.mac, model), "send")!;
		const transcript = withTicks(await conversationOf(session, ctx.mac), "read")!;
		const take = async (n: number) => {
			await feed.submit({ parts: ["Go."], whenBusy: "followUp", requestId: `turn-${n}` }, ctx.mac);
			const done = (view: unknown) => JSON.stringify(view ?? "").includes(`"Step ${n}."`);
			return JSON.stringify(await until(transcript.view, done, within(`step ${n}`, ctx.mac)));
		};
		assert.match(await take(0), /First unconfirmed: false/);
		// Main has it at once, and what is claimed there can't start there.
		const there = await shown(main.ideas, "First", ctx.main, ({ claim }) => claim === session);
		assert.deepEqual([there.claimedBy, there.claimAway], ["Boss", true]);
		// Opening main's page doesn't take it for a session that is gone.
		await main.ideas.prune({}, ctx.main);
		await mac.ideas.syncNow({}, ctx.mac);
		await shown(mac.ideas, "First", ctx.mac, ({ claim, claimAway }) => claim === session && !claimAway);

		await main.ideas.disconnect({}, ctx.main);
		assert.match(await take(1), /Second unconfirmed: true/);
	});
});

test("the routes answer nobody without the token, nor another version of them", { timeout: 90_000 }, async () => {
	await twoPis(async (main, _mac, ctx) => {
		const ask = async (path: string, token: string | undefined, body: object) => {
			const headers = { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) };
			const init = { method: "POST", headers, body: JSON.stringify(body) };
			return (await fetch(`${address(main)}/x/natsume.ideas/${path}`, init)).status;
		};
		const asked = { since: 0, run: "", changes: [], leaving: [], conflicts: [] };
		const good = { protocol: 1, name: "Mac", asked };
		assert.equal(await ask("sync", undefined, good), 401);
		assert.equal(await ask("sync", "ideas-x", good), 401);
		const { token } = await main.ideas.letIn({}, ctx.main);
		assert.equal(await ask("sync", token, good), 200);
		assert.equal(await ask("sync", `${token}x`, good), 401);
		assert.equal(await ask("take", undefined, good), 401);
		assert.equal(await ask("sync", token, { ...good, protocol: 2 }), 409);
		assert.equal(await ask("sync", token, { ...good, asked: { ...asked, since: -1 } }), 400);
		assert.equal(await ask("take", token, good), 400);
		// The token is in nothing that is shown afterwards.
		assert.ok(!JSON.stringify(main.ideas.sync.value ?? {}).includes(token));
	});
});
