import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { BoardKind } from "../contract.ts";
import { FLOWS } from "../flows.ts";
import { fetchFrom, openRouter } from "./openrouter-stub.ts";

/** Stands in for the services, so that nothing goes to the network. */
function services(): void {
	globalThis.fetch = async (input) =>
		Response.json(
			String(input).includes("anthropic")
				? { five_hour: { utilization: 7, resets_at: null } }
				: { quota_snapshots: { premium_interactions: { entitlement: 10, remaining: 4, percent_remaining: 40 } } },
		);
	globalThis.fetch = fetchFrom(openRouter(), globalThis.fetch);
}

async function board(w: World, stored: boolean): Promise<void> {
	services();
	await w.vault();
	const thing = await w.thing(BoardKind.name);
	const hold = (flow: string, given?: object) =>
		w.server.host.root(async (root) => {
			const signIns = await root.get(CredentialSignIns, { person: w.person.person });
			const credential = given ?? { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 };
			return signIns.hold({ flow: flow as never, credential }, root);
		}, BACKGROUND_CONTEXT);
	await w.as(async (ctx) => {
		const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		if (stored) {
			const report = await until(ref.report, (r) => r.claude.signedIn, within("the stored report", ctx));
			assert.equal(report.claude.limits[0]?.used, 7);
			// Reads with the stored tokens.
			await ref.refresh(ctx);
		}
		await ref.signIn({ service: "claude", attempt: await hold(FLOWS.claude) }, ctx);
		await ref.signIn({ service: "copilot", attempt: await hold(FLOWS.copilot) }, ctx);
		const report = await until(ref.report, (r) => r.copilot.limits.length > 0, within("both read", ctx));
		assert.equal(report.claude.problem, "");
		assert.equal(report.copilot.limits[0]?.used, 60);
		// Versions before OpenRouter have no such method.
		if (ref.connectOpenRouter === undefined) return;
		if (stored) {
			await until(ref.openrouter, (now) => now.balanceKey && now.lowBelow === 12, within("the stored keys", ctx));
			await ref.disconnectOpenRouter({}, ctx);
		}
		const attempt = await hold(FLOWS.openrouter, { type: "api_key", key: "mgmt-1" });
		assert.equal(await ref.connectOpenRouter({ attempt }, ctx), "");
		await ref.setLowCredit({ dollars: 12 }, ctx);
		await until(ref.openrouter, (now) => now.balanceKey && now.credit !== null, within("openrouter", ctx));
	});
}

export default {
	write: (w) => board(w, false),
	check: (w) => board(w, true),
} satisfies Seed;
