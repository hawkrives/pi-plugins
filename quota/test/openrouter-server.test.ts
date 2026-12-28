import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { BoardKind } from "../contract.ts";
import { FLOWS } from "../flows.ts";
import { board } from "./board.ts";
import { fetchFrom, openRouter } from "./openrouter-stub.ts";

test("keys: kept by their kind, read, kept numbers on a failure, removed", { timeout: 90_000 }, async (t) => {
	const stub = openRouter();
	t.mock.method(globalThis, "fetch", fetchFrom(stub, globalThis.fetch));
	const plugins = await installed(await mkdtemp(join(tmpdir(), "pi-quota-")), ["quota"]);
	const k = await testServer({ plugins }, context);
	try {
		const id = await board(k, context);
		const ann = await owner(k, context);
		const hold = (key: string) =>
			k.host.root(async (root) => {
				const signIns = await root.get(CredentialSignIns, { person: ann.person });
				return signIns.hold({ flow: FLOWS.openrouter, credential: { type: "api_key", key } }, root);
			}, context);
		await (await k.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
			const ref = withTicks(found, "manage")!;
			const connect = async (key: string) => ref.connectOpenRouter({ attempt: await hold(key) }, ctx);
			const seen = (wanted: (state: NonNullable<typeof ref.openrouter.value>) => boolean) =>
				until(ref.openrouter, wanted, within("openrouter", ctx));

			assert.equal(await connect("wrong"), "signInAgain");
			assert.equal(ref.openrouter.value?.apiKey ?? false, false);

			// Pasted with the spaces a copy can bring along.
			assert.equal(await connect(" api-1 "), "");
			let state = await seen((s) => s.use !== null && s.refused);
			assert.deepEqual([state.use?.today, state.use?.limit?.used, state.credit], [0.31, 12, null]);
			assert.equal(await connect("api-2"), "taken");

			assert.equal(await connect("mgmt-1"), "");
			state = await seen((s) => s.credit !== null);
			assert.equal(state.balanceKey, true);
			assert.equal(state.refused, false);
			assert.equal(state.credit?.left.toFixed(2), "3.42");
			assert.ok(stub.asked.at(-1)?.endsWith("/api/v1/credits mgmt-1"));

			await ref.setLowCredit({ dollars: 12 }, ctx);
			stub.down = true;
			await ref.refresh(ctx);
			state = await seen((s) => s.creditProblem !== "");
			assert.deepEqual(
				[state.useProblem, state.creditProblem, state.use?.today, state.credit?.left.toFixed(2)],
				["unreachable", "unreachable", 0.31, "3.42"],
			);

			await ref.disconnectOpenRouter({}, ctx);
			state = await seen((s) => !s.apiKey);
			assert.deepEqual([state.balanceKey, state.use, state.credit, state.lowBelow], [false, null, null, 12]);
			stub.asked.length = 0;
			await ref.refresh(ctx);
			assert.deepEqual(stub.asked, []);
		}, context);
	} finally {
		await k.close(context);
	}
});
