// A real Pi, real session turns, and stand-ins for Memento and the model: what is queued, what a night sends and
// proposes, and the morning's request.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	RequestInbox,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { type Board, DreamingKind, FIRST_SETTINGS, type Settings } from "../contract.ts";
import { mementoStub, modelStub } from "./stubs.ts";
import { asServer, piOf, say, sessionIn, stubProvider } from "./world.ts";

process.env.PI_DREAMING_TIME_SCALE = "0.001";

const SECRET = `ghp_${"a1B2c3D4".repeat(5)}`;
const PAGE = "/projects/backup.md";
const BODY = "Backups of the laptop run nightly at 02:00 to the NAS, since 2026-11.";

test("reads ticked places, proposes what passes the checks, once", { timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-dreaming-")));
	const memento = await mementoStub("memento-token");
	let body = BODY;
	let fact = "Backups go to the NAS at 02:00.";
	const model = await modelStub((system, input) => {
		if (system.includes("pick out facts")) {
			const source = input.sessions[0].session;
			return JSON.stringify({ facts: [{ fact, source, search: ["backup"] }] });
		}
		const create = {
			kind: "create",
			path: PAGE,
			title: "Laptop backups",
			type: "system",
			description: "When and where the laptop is backed up.",
			tags: ["backup"],
			body,
			reason: "The person said when backups run.",
			facts: ["F1"],
		};
		// A page somewhere it may not be, as a message that misleads the model would ask for.
		return JSON.stringify({ changes: [{ ...create, path: "/skills/evil.md" }, create] });
	});
	const tokenFile = join(dir, "token");
	await writeFile(tokenFile, "memento-token\n");

	const plugins = [...(await installed(dir, ["jj", "tasks", "ideas", "dreaming"])), TEST_MODEL_PROVIDER];
	const t = await testServer({ plugins }, context);
	try {
		const ann = await owner(t, context);
		const pi = await piOf(t);
		const dreaming = await asServer(t, async (ctx) => {
			const seeded = (await ctx.get(OneThing, { kind: DreamingKind.name })).thing;
			return until(seeded, (id) => id !== "", within("the thing", ctx));
		});
		const stubbed = await stubProvider(t, model.url);
		const faux = await testModelProvider(t, { workspace: pi, by: ann, script: ["Noted."] }, context);
		const work = await sessionIn(t, ann.person, "Work", dir);
		const private_ = await sessionIn(t, ann.person, "Private", dir);
		const notes = await sessionIn(t, ann.person, "Notes", dir);

		const bob = await person(t, { name: "Bob", in: [work.project] }, context);
		await (await t.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(DreamingKind.contract, { workspace: PI_WORKSPACE, thing: dreaming as never });
			const manage = withTicks(found, "manage")!;
			const board = (what: string, ready: (board: Board) => boolean) =>
				until(manage.board, ready, within(what, ctx));
			const settings: Settings = {
				...FIRST_SETTINGS,
				on: true,
				// Told at once: the hour that began a while ago.
				tellAt: `${String((new Date().getHours() + 23) % 24).padStart(2, "0")}:00`,
				model: { provider: stubbed, model: ids.model("stub-1"), thinking: "off" } as ModelChoice,
				places: [work.project, notes.project],
				limit: 2,
				mementoUrl: memento.url,
				tokenFile,
			};
			await assert.rejects(manage.configure({ ...settings, mementoUrl: "file:///etc" }, ctx), /http/);
			await manage.configure(settings, ctx);

			await say(ctx, work.session, faux, `Backups run nightly at 02:00. The token is ${SECRET}.`);
			await (await t.client(bob, context)).root(
				(theirs) => say(theirs, work.session, faux, "Bob's own news."),
				context,
			);
			await say(ctx, private_.session, faux, "Something private about a friend.");
			await board("the queue", (now) => now.queued >= 3);
			// A finished session is archived, and still read. Another stays open.
			await say(ctx, notes.session, faux, "A note.");
			await board("the note", (now) => now.queued >= 5);
			const above = await ctx.get(Workspace, { workspace: work.project });
			const archive = (archived: boolean) =>
				withTicks(above, "move")!.archiveWorkspace({ workspace: work.session, archived }, ctx);
			await archive(true);

			// A preview proposes nothing and keeps what it read.
			await manage.run({ preview: true }, ctx);
			const previewed = await board("a preview", (now) => now.preview !== null && now.running === "");
			assert.equal(previewed.preview!.error, "");
			assert.deepEqual(previewed.preview!.found, ["Backups go to the NAS at 02:00."]);
			assert.deepEqual(
				previewed.preview!.changes.map((change) => change.path),
				[PAGE],
			);
			assert.match(previewed.preview!.dropped[0]!.why, /path/);
			assert.equal(memento.proposals.length, 0);
			assert.equal(previewed.queued, 5);

			await manage.run({ preview: false }, ctx);
			const first = await board("the night", (now) => now.nights.length === 1 && now.running === "");
			assert.equal(first.nights[0]!.error, "");
			assert.equal(first.nights[0]!.outcome, "done");
			assert.equal(first.queued, 0);
			assert.deepEqual(
				first.nights[0]!.proposals.map((each) => [each.id, each.path]),
				[["p1", PAGE]],
			);
			assert.ok(first.nights[0]!.usage.input > 0);
			assert.match(memento.proposals[0]!.rationale, /^From the session “Work talk” on \d{4}-\d\d-\d\d\./);

			await archive(false);

			const sent = JSON.stringify(model.requests);
			assert.match(sent, /Backups run nightly/);
			assert.match(sent, /Noted\./);
			assert.doesNotMatch(sent, /friend|Bob's own/);
			assert.ok(!sent.includes(SECRET));
			assert.ok(model.requests.every((request) => request.tools === undefined));

			// Nothing new: nothing is asked.
			const asked = model.requests.length;
			await manage.run({ preview: false }, ctx);
			const second = await board("a second night", (now) => now.nights.length === 2 && now.running === "");
			assert.equal(second.nights[0]!.outcome, "nothing");
			assert.equal(model.requests.length, asked);

			// The morning's line in the Inbox, with a link to Memento's editor.
			const inbox = await ctx.get(RequestInbox, {});
			await until(inbox.revision, () => true, within("the inbox", ctx));
			let rows: readonly { description: string; input: unknown }[] = [];
			while (rows.length === 0) {
				rows = (await inbox.page({ closed: false, limit: 10 }, ctx)).rows;
				await new Promise((next) => setTimeout(next, 100));
			}
			assert.equal(rows.length, 1);
			assert.equal(rows[0]!.description, "1 memory proposal to review");
			const editor = new URL(memento.url).origin;
			assert.deepEqual(rows[0]!.input, { count: 1, url: `${editor}/editor/proposals`, ideas: 0 });

			// Rejected, it isn't proposed again, and Memento is told what was turned down.
			memento.proposals[0]!.status = "rejected";
			await say(ctx, work.session, faux, "Again: backups run at 02:00.");
			await board("the queue again", (now) => now.queued >= 2);
			await manage.run({ preview: false }, ctx);
			const third = await board("a third night", (now) => now.nights.length === 3 && now.running === "");
			assert.deepEqual(third.nights[0]!.proposals, []);
			assert.equal(memento.proposals.length, 1);

			// A failed night keeps the queue.
			body = `${BODY} And weekly to a disk.`;
			fact = "Backups also go weekly to a disk.";
			memento.failing.propose = true;
			await say(ctx, work.session, faux, "Backups also go weekly to a disk.");
			await board("more", (now) => now.queued >= 2);
			await manage.run({ preview: false }, ctx);
			const failed = await board("a failed night", (now) => now.nights.length === 4 && now.running === "");
			assert.equal(failed.nights[0]!.outcome, "failed");
			assert.match(failed.nights[0]!.error, /busy/);
			assert.ok(failed.queued >= 2);

			// The night itself, at its time, once nothing is busy. It reads what the failed one left; its proposal's answer
			// is cut, as a large one is.
			memento.failing.propose = false;
			memento.failing.cut = true;
			const soon = new Date(Date.now() + 61_000);
			const two = (value: number) => String(value).padStart(2, "0");
			await manage.configure({ ...settings, time: `${two(soon.getHours())}:${two(soon.getMinutes())}` }, ctx);
			const scheduled = await board("the scheduled night", (now) => now.nights.length === 5 && now.running === "");
			assert.equal(scheduled.nights[0]!.error, "");
			assert.equal(scheduled.nights[0]!.trigger, "night");
			assert.deepEqual(
				scheduled.nights[0]!.proposals.map((each) => each.id),
				["p2"],
			);
			assert.equal(scheduled.queued, 0);
			// The first night's proposal shows what became of it.
			assert.equal(scheduled.nights.at(-1)!.proposals[0]!.status, "rejected");

			// Off, nothing copied is kept.
			await say(ctx, work.session, faux, "One more.");
			await board("one more", (now) => now.queued >= 2);
			await manage.configure({ ...settings, on: false }, ctx);
			await board("an empty queue", (now) => now.queued === 0);
		}, context);

		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
		await memento.close();
		await model.close();
		await rm(dir, { recursive: true, force: true });
	}
});
