// Against a real Pi server with a scripted model, and a stand-in for the push service.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, RequestInbox, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { Alerts, DEFAULTS, type Settings } from "../contract.ts";
import { pushService } from "./push-service.ts";
import { ASK, start } from "./session.ts";

/** Waits until `done`, for a while at most. */
async function eventually(done: () => boolean, what: string) {
	for (let left = 1200; !done(); left--) {
		assert.ok(left > 0, `never: ${what}`);
		await sleep(50);
	}
}

test("a phone is told what waits, and nothing of what it says", { timeout: 600_000 }, async () => {
	process.env.PI_ALERTS_TICK_MS = "100";
	process.env.PI_ALERTS_LOOKING_MS = "1000";
	process.env.PI_ALERTS_RETRY_MS = "10";
	process.env.PI_ALERTS_MINUTE_MS = "1";
	const dir = await mkdtemp(join(tmpdir(), "pi-alerts-"));
	const push = await pushService();
	const t = await testServer({ plugins: [...(await installed(dir, ["alerts"])), TEST_MODEL_PROVIDER] }, context);
	try {
		const ann = await owner(t, context);
		await t.host.root(async (ctx) => {
			const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", ctx));
		}, context);

		await (await t.client(ann, context)).root(async (ctx) => {
			const alerts = await ctx.get(Alerts, {});
			const view = () => alerts.view.value!;
			const watching = await alerts.view.watch(ctx);
			await eventually(() => (alerts.view.value?.publicKey ?? "") !== "", "the key");
			const set = (change: Partial<Settings>) => alerts.configure({ ...DEFAULTS, delaySeconds: 0, ...change }, ctx);
			await set({});

			await assert.rejects(alerts.connect({ ...push.device, endpoint: "http://example.org/x" }, ctx), /https/);
			await alerts.connect(push.device, ctx);
			await eventually(() => view().phones.length === 1, "the phone");
			assert.doesNotMatch(JSON.stringify(view()), new RegExp(push.device.auth));
			await alerts.test(ctx);
			assert.equal(push.got.at(-1)?.body, "This is a test alert");

			// A waiting question, once: the session's name and the kind, and where to go.
			const session = await start(t, ann, "Errands", [ASK, "Done."]);
			await eventually(() => push.got.length === 2, "the question's alert");
			assert.deepEqual(push.got[1], {
				title: "Errands",
				body: "A question is waiting",
				navigate: `https://pi.example/at/w/${session}`,
			});
			await sleep(600);
			assert.equal(push.got.length, 2, "told once");

			// Two wait while quiet: held, then one alert that names no session, when the hours end.
			const hour = new Date().getUTCHours();
			const clock = (h: number) => `${String((h + 24) % 24).padStart(2, "0")}:00`;
			await set({ quiet: { on: true, from: clock(hour - 1), to: clock(hour + 2), zone: "UTC" } });
			await start(t, ann, "One", [ASK, "Done."]);
			await start(t, ann, "Three", [ASK, "Done."]);
			const inbox = await ctx.get(RequestInbox, {});
			for (let left = 600; (await inbox.count({}, ctx)) < 3; left--) {
				assert.ok(left > 0, "never: three waiting");
				await sleep(50);
			}
			await sleep(600);
			assert.equal(push.got.length, 2, "quiet");
			await set({});
			await eventually(() => push.got.length === 3, "after quiet hours");
			assert.equal(push.got[2]?.body, "2 questions");
			assert.equal(push.got[2]?.title, "Pi");
			assert.match(push.got[2]!.navigate, /\/-\/~inbox$/);

			// A long run's end is told only when asked for; names can be left out.
			await set({ longRuns: true, longMinutes: 1, names: false });
			const done = await start(t, ann, "Long", ["Fine."]);
			await eventually(() => push.got.length === 4, "the finished run");
			assert.deepEqual(push.got[3], {
				title: "A session",
				body: "The run finished",
				navigate: `https://pi.example/at/w/${done}`,
			});

			// A failed run: the error's words stay here.
			await set({});
			const broken = await start(t, ann, "Broken", ["\u0001call x SECRET-ERROR"]);
			await eventually(() => push.got.length === 5, "the failure");
			assert.deepEqual(push.got[4], {
				title: "Broken",
				body: "The session failed",
				navigate: `https://pi.example/at/w/${broken}`,
			});

			// Looked at, nothing is sent; looking away, a waiting request is.
			await set({ delaySeconds: 3 });
			const watched = await start(t, ann, "Watched", [ASK, "Done."]);
			for (let i = 0; i < 12; i++) {
				await alerts.looking({ session: watched }, ctx);
				await sleep(500);
			}
			assert.equal(push.got.length, 5, "looked at");
			await eventually(() => push.got.length === 6, "after looking away");

			// A busy service is asked again; one that says the phone is gone loses it.
			push.answers.push(503);
			await alerts.test(ctx);
			assert.equal(push.got.length, 7);
			push.answers.push(410);
			await alerts.test(ctx);
			await eventually(() => view().phones.length === 0, "the phone removed");
			assert.equal(view().log[0]?.problem, "gone");
			assert.doesNotMatch(JSON.stringify([push.got, view().log]), /SECRET/);
			await watching.stop();
		}, context);
	} finally {
		await t.close(context);
		push.close();
		await rm(dir, { recursive: true, force: true });
	}
});
