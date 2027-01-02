// The plugin on a real session's worker.

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, UsageDoc } from "@earendil-works/pi-roam/v1/worker";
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
