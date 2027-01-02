import assert from "node:assert/strict";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AutocompactDefaultsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

async function installed(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-autocompact-"));
	await cp(ROOT, dir, { recursive: true, verbatimSymlinks: true });
	return dir;
}

test("global defaults thing persists updates", { timeout: 60_000 }, async () => {
	const dir = await installed();
	const k = await testServer({ plugins: [dir] }, context);
	try {
		const ann = await owner(k, context);
		let defaultsId = "";
		await k.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: AutocompactDefaultsKind.name })).thing;
			await until(seeded, (id) => id !== "", within("the autocompact defaults", root));
			defaultsId = seeded.value;
		}, context);

		await (await k.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(AutocompactDefaultsKind.contract, {
				workspace: PI_WORKSPACE,
				thing: defaultsId as never,
			});
			const granted = withTicks(found, "configure")!;
			await until(granted.defaults, (d) => d !== undefined, within("initial defaults", ctx));
			assert.deepEqual(granted.defaults.value, {});
			await granted.setDefaults(
				{ enabled: true, window: 200_000, keepRecentTokens: 15_000, backgroundTokens: 0 },
				ctx,
			);
			await until(granted.defaults, (d) => d.window === 200_000, within("updated defaults", ctx));
			assert.deepEqual(granted.defaults.value, {
				enabled: true,
				window: 200_000,
				keepRecentTokens: 15_000,
				backgroundTokens: 0,
			});
			assert.deepEqual(granted.idle.value, { compact: false });
			await granted.setIdle({ compact: true }, ctx);
			await until(granted.idle, ({ compact }) => compact, within("the idle setting", ctx));
			assert.equal(granted.defaults.value.window, 200_000);
		}, context);
	} finally {
		await k.stop(context);
	}
});
