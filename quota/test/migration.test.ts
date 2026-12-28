import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { BoardKind, BoardKindV1 } from "../contract.ts";
import { board } from "./board.ts";
import { OLD } from "./old-server.ts";

test("opens the store 0.1.1 left: the old numbers, and no OpenRouter key yet", { timeout: 90_000 }, async () => {
	const plugins = await installed(await mkdtemp(join(tmpdir(), "pi-quota-")), ["quota"]);
	const server = join(plugins[0]!, "quota/server.ts");
	const current = await readFile(server, "utf8");
	await writeFile(server, 'export { default } from "./test/old-server.ts";\n');
	let k = await testServer({ plugins }, context);
	try {
		const id = await board(k, context);
		await (await k.client(await owner(k, context), context)).root(async (ctx) => {
			const found = await ctx.get(BoardKindV1.contract, { workspace: PI_WORKSPACE, thing: id as never });
			await withTicks(found, "manage")!.refresh(ctx);
		}, context);

		await writeFile(server, current);
		k = await k.restart(context);
		assert.equal(await board(k, context), id);
		await (await k.client(await owner(k, context), context)).root(async (ctx) => {
			const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
			const ref = withTicks(found, "manage")!;
			const report = await until(ref.report, (r) => r.copilot.signedIn, within("the old report", ctx));
			assert.deepEqual(report.copilot, OLD);
			const state = await until(ref.openrouter, (s) => s !== undefined, within("openrouter", ctx));
			assert.deepEqual([state.apiKey, state.balanceKey, state.lowBelow], [false, false, 5]);
		}, context);
		assert.deepEqual(k.errors, []);
	} finally {
		await k.close(context);
	}
});
