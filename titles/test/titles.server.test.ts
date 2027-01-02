// A real Pi and its sessions, with a stand-in for the model: which session's name is replaced, and by what.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { modelStub } from "../../dreaming/test/stubs.ts";
import { asServer, say, sessionIn, stubProvider } from "../../dreaming/test/world.ts";
import { installed } from "../../tasks/test/installed.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { Titles } from "../contract.ts";

const FIRST =
	"Please tidy up the docs in the repository, they are a real mess and nobody can find a thing in them any more.";
/** The first message as Pi Roam itself names a session by it. */
const CUT = FIRST.slice(0, 100).trimEnd();

test("a small model names a session", { timeout: 180_000 }, async (run) => {
	// What the server says when a model gives no title: expected below, and nowhere else.
	const said = run.mock.method(console, "error", () => {});
	process.env.PI_TITLES_WAIT_MS = "3000";
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-titles-")));
	/** What the model answers the next requests for a title; the agents always get `Noted.`. */
	let answer: () => string | Promise<string> = () => '"Tidy the docs."';
	const asked: string[] = [];
	const model = await modelStub((system) => {
		if (!system.startsWith("You name a chat")) return "Noted.";
		asked.push(JSON.stringify(model.requests.at(-1)));
		return answer();
	});
	const t = await testServer({ plugins: await installed(dir, ["titles"]) }, context);
	try {
		const ann = await owner(t, context);
		const provider = await stubProvider(t, model.url);
		const work = await sessionIn(t, ann.person, "Work", dir);
		const bob = await person(t, { name: "Bob", in: [] }, context);

		/** A new session, as the new chat box makes it (`fromFirstMessage`) or with a name someone chose. */
		const make = (name: string, fromFirstMessage: boolean) =>
			asServer(t, async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: ann.person } as const;
				const input = fromFirstMessage ? { nameFromFirstMessage: true } : {};
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: work.project, name, input, by },
					ctx,
				);
				return sessionOf(made.workspace);
			});

		await (await t.client(ann, context)).root(async (ctx) => {
			const workspace = (session: SessionId) => ctx.get(Workspace, { workspace: session as WorkspaceId });
			const named = async (session: SessionId, name: string) =>
				until((await workspace(session)).info, (info) => info.name === name, within(`the name ${name}`, ctx));
			const nameOf = async (session: SessionId) =>
				(await until((await workspace(session)).info, () => true, ctx)).name;
			const rename = async (session: SessionId, name: string) =>
				withTicks(await workspace(session), "rename")!.setName({ name }, ctx);
			const titles = await ctx.get(Titles, {});

			// The first message of a new chat, through a provider that only a session may ask.
			const fresh = await make("New session", true);
			await say(ctx, fresh, provider, FIRST, "stub-1");
			await named(fresh, "Tidy the docs");
			assert.equal(asked.length, 1);
			assert.match(asked[0]!, /they are a real mess/);

			// Later messages leave it alone.
			await say(ctx, fresh, provider, "Now the changelog too.", "stub-1");

			// A name someone chose, at the make or before the first message, stays.
			const chosen = await make("My plans", false);
			await say(ctx, chosen, provider, FIRST, "stub-1");
			const early = await make("New session", true);
			await rename(early, "Mine");
			await say(ctx, early, provider, FIRST, "stub-1");
			await sleep(5000);
			assert.equal(await nameOf(chosen), "My plans");
			assert.equal(await nameOf(early), "Mine");
			assert.equal(await nameOf(fresh), "Tidy the docs");
			assert.equal(asked.length, 1);

			// So does one chosen while the model is answering.
			let release = () => {};
			answer = () =>
				new Promise((done) => {
					release = () => done("Too late");
				});
			const late = await make("New session", true);
			await say(ctx, late, provider, FIRST, "stub-1");
			await until((await workspace(late)).info, (info) => info.name === CUT, within("the cut", ctx));
			while (asked.length < 2) await sleep(100);
			await rename(late, "Chosen late");
			release();
			await sleep(1000);
			assert.equal(await nameOf(late), "Chosen late");

			// A model that gives no title leaves Pi Roam's.
			answer = () => "  ";
			const blank = await make("New session", true);
			await say(ctx, blank, provider, FIRST, "stub-1");
			while (said.mock.callCount() < 1) await sleep(100);
			assert.equal(await nameOf(blank), CUT);
			assert.match(String(said.mock.calls[0]!.arguments[0]), /titles: no title for a new session: .*gave no title/);
			assert.equal(said.mock.callCount(), 1);
			await assert.rejects(titles.rename({ session: blank }, ctx), /gave no title/);

			// Asked for, it replaces any name, from all that was said.
			answer = () => "Docs and changelog";
			assert.deepEqual(await titles.rename({ session: fresh }, ctx), { name: "Docs and changelog" });
			await named(fresh, "Docs and changelog");
			assert.match(asked.at(-1)!, /they are a real mess/);
			assert.match(asked.at(-1)!, /Now the changelog too/);
			assert.match(asked.at(-1)!, /Noted\./);

			const empty = await make("Empty", false);
			await assert.rejects(titles.rename({ session: empty }, ctx), /Nothing has been said/);
			const conversation = await conversationOf(empty, ctx);
			await withTicks(conversation, "send")!.submit(
				{ parts: ["Hello"], whenBusy: "followUp", requestId: "no-model" },
				ctx,
			);
			await assert.rejects(titles.rename({ session: empty }, ctx), /no model/);

			// Only who may rename the session may ask.
			const share = withTicks(await ctx.get(Workspace, { workspace: work.project }), "share")!;
			await share.setRole({ party: { kind: "person", person: bob.person }, role: "viewer" }, ctx);
		}, context);
		await (await t.client(bob, context)).root(async (ctx: Ctx<PiRoamPrincipal>) => {
			const titles = await ctx.get(Titles, {});
			await assert.rejects(titles.rename({ session: work.session }, ctx), /may not rename/);
		}, context);
	} finally {
		await t.close(context);
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
