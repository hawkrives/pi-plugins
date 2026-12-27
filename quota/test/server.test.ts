import assert from "node:assert/strict";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind } from "../contract.ts";
import { FLOWS } from "../flows.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The plugin as a Pi installs it: its folder apart from the Pi Roam running it, which the build tells apart. */
async function installed(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-quota-"));
	await cp(ROOT, dir, { recursive: true, verbatimSymlinks: true });
	return dir;
}

test("sign in, refresh an expired token, read, sign out", { timeout: 60_000 }, async (t) => {
	const asked: string[] = [];
	t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		asked.push(`${url} ${new Headers(init?.headers).get("authorization") ?? ""}`);
		if (url.endsWith("/oauth/token")) {
			return Response.json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600 });
		}
		return Response.json(
			url.includes("anthropic")
				? { five_hour: { utilization: 7, resets_at: null } }
				: { quota_snapshots: { premium_interactions: { entitlement: 10, remaining: 4, percent_remaining: 40 } } },
		);
	});
	const k = await testServer({ plugins: [await installed()] }, context);
	try {
		await k.host.root(async (root) => {
			// Pi's file vault is made as its kind registers: a sign-in before it is refused.
			const vault = (await root.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", root));
		}, context);
		const ann = await owner(k, context);
		let board = "";
		await k.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: BoardKind.name })).thing;
			await until(seeded, (id) => id !== "", within("the board", root));
			board = seeded.value;
		}, context);
		const hold = (flow: string, credential: unknown) =>
			k.host.root(async (root) => {
				const signIns = await root.get(CredentialSignIns, { person: ann.person });
				return signIns.hold({ flow: flow as never, credential }, root);
			}, context);

		await (await k.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing: board as never });
			const ref = withTicks(found, "manage")!;
			const claude = await hold(FLOWS.claude, { type: "oauth", access: "old", refresh: "r", expires: 0 });
			await ref.signIn({ service: "claude", attempt: claude }, ctx);
			const copilot = await hold(FLOWS.copilot, { type: "oauth", access: "short", refresh: "gh", expires: 0 });
			await ref.signIn({ service: "copilot", attempt: copilot }, ctx);
			await until(ref.report, (r) => r.copilot.limits.length > 0, within("both read", ctx));
			assert.equal(ref.report.value?.claude.limits[0]?.used, 7);
			assert.equal(ref.report.value?.copilot.limits[0]?.used, 60);
			assert.ok(asked.some((a) => a.endsWith("/api/oauth/usage Bearer new-access")));
			assert.ok(asked.some((a) => a.endsWith("/copilot_internal/user token gh")));
			// The rotated credential was kept: the next read refreshes nothing.
			asked.length = 0;
			await ref.refresh(ctx);
			assert.ok(!asked.some((a) => a.includes("/oauth/token")));
			await ref.signOut({ service: "claude" }, ctx);
			await until(ref.report, (r) => !r.claude.signedIn, within("signed out", ctx));
		}, context);
	} finally {
		await k.close(context);
	}
});
