// The plugin on a real session's worker.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, UsageDoc } from "@earendil-works/pi-roam/v1/worker";
import { AutocompactDefaultsKind } from "../contract.ts";
import { compactsIdle } from "../idle.ts";
import { LONG } from "./world.ts";

const PLUGIN = join(import.meta.dirname, "..");

test("a session's compaction is summarized by the plugin, and paid by the conversation", async () => {
	const server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(server, { plugins: [PLUGIN], settings: "agent thing" }, context);
		try {
			h.respond([
				fauxAssistantMessage(LONG),
				fauxAssistantMessage(LONG),
				fauxAssistantMessage("<analysis>Hm.</analysis><summary>The parser is fixed.</summary>"),
			]);
			await h.ask("Fix the parser.", context);
			await h.ask("And the printer.", context);
			const { durable } = await h.harness(context);
			const root = await durable.root(context);
			const spent = async () => {
				const usage = await durable.snapshot(UsageDoc, root.id, context);
				return Object.values(usage?.models ?? {}).reduce((sum, { output }) => sum + output, 0);
			};
			const before = await spent();
			await durable.waitForTask(await root.compact(undefined, context), context);
			const left = JSON.stringify((await root.context(context)).messages);
			assert.match(left, /The parser is fixed\./);
			assert.doesNotMatch(left, /Hm\./);
			assert.ok((await spent()) > before);
		} finally {
			await h.close(context);
		}
	} finally {
		await server.close(context);
	}
});

test("a session follows the idle setting, unless its conversation or the defaults have auto-compaction off", async () => {
	const server = await testServer({ plugins: [PLUGIN, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(server, { plugins: [PLUGIN] }, context);
		try {
			const thing = await server.host.root(async (ctx) => {
				const seeded = (await ctx.get(OneThing, { kind: AutocompactDefaultsKind.name })).thing;
				return (await until(seeded, (id) => id !== "", within("the defaults", ctx))) as never;
			}, context);
			const ann = await owner(server, context);
			const client = await server.client(ann, context);
			const change = (enabled: boolean, compact: boolean) =>
				client.root(async (ctx) => {
					const found = await ctx.get(AutocompactDefaultsKind.contract, { workspace: PI_WORKSPACE, thing });
					const ref = withTicks(found, "configure")!;
					await ref.setDefaults({ enabled }, ctx);
					await ref.setIdle({ compact }, ctx);
				}, context);
			const held = (agent: Parameters<typeof compactsIdle>[1], expected: boolean) =>
				h.held(thing, (now) => compactsIdle(now as never, agent) === expected, within("the setting", context));
			await held({}, false);
			await change(true, true);
			const now = (await held({}, true)) as never;
			assert.equal(compactsIdle(now, { compaction: { enabled: false } }), false);
			await change(false, true);
			await held({}, false);
		} finally {
			await h.close(context);
		}
	} finally {
		await server.close(context);
	}
});
