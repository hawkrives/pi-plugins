import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT, Question, until } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { Alerts, DEFAULTS } from "../contract.ts";
import { newKeyPair } from "../webpush.ts";

const ENDPOINT = "https://push.example/device";

/** Stands in for the push service, and notes what was asked of it. */
function service(): string[] {
	const asked: string[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		if (String(input) !== ENDPOINT) return real(input, init);
		asked.push(String(input));
		return new Response(null, { status: 201 });
	};
	return asked;
}

export default {
	/** A device, settings, a send in the log, and a request still waiting. */
	async write(w: World) {
		process.env.PI_ALERTS_TICK_MS = "100";
		service();
		await w.vault();
		await w.as(async (ctx) => {
			const alerts = await ctx.get(Alerts, {});
			const watching = await alerts.view.watch(ctx);
			await until(alerts.view, (view) => (view?.publicKey ?? "") !== "", within("the key", ctx));
			await alerts.configure({ ...DEFAULTS, delaySeconds: 3600 }, ctx);
			await alerts.connect(
				{
					endpoint: ENDPOINT,
					p256dh: newKeyPair().publicKey,
					auth: "BTBZMqHH6r4Tts7J_aSIgg",
					origin: "https://pi.example",
					label: "iPhone",
				},
				ctx,
			);
			await alerts.test(ctx);
			await watching.stop();
		});
		await w.server.host.root(async (root) => {
			const things = await root.get(Things, {});
			const by = { kind: "person", person: w.person.person } as const;
			const workspace = await things.pi({}, root);
			await raiseAsServer(things, Question, { workspace, input: { question: "Yes?" }, why: "seed", by }, root);
		}, BACKGROUND_CONTEXT);
		// Nothing shows a request taken into the waiting list.
		await sleep(1000);
	},
	/** The stored device, key and settings still send. */
	async check(w: World) {
		const asked = service();
		await w.vault();
		await w.as(async (ctx) => {
			const alerts = await ctx.get(Alerts, {});
			const watching = await alerts.view.watch(ctx);
			const view = await until(alerts.view, (now) => (now?.publicKey ?? "") !== "", within("the key", ctx));
			assert.equal(view!.settings.delaySeconds, 3600);
			assert.equal(view!.phones[0]?.label, "iPhone");
			assert.equal(view!.log[0]?.problem, "");
			await alerts.test(ctx);
			assert.equal(asked.length, 1);
			await alerts.configure({ ...view!.settings, delaySeconds: 30 }, ctx);
			await watching.stop();
		});
	},
} satisfies Seed;
