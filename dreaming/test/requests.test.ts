// The morning's request as version 1 asked it, answered after an update.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { admin, bool, BACKGROUND_CONTEXT as context, int, obj, Request, str } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";
import { messages } from "../messages.ts";
import { dreamingPlugin } from "../plugin.ts";
import { asServer } from "./world.ts";

const Version1 = dreamingPlugin.request("review", {
	version: 1,
	input: obj({ count: int({ min: 1 }), url: str() }),
	answer: obj({ done: bool() }),
	answeredBy: { atLeast: admin },
	title: messages.message("requestTitle"),
	describe: ({ count }) => `${count} to review`,
});

test("a request asked before the update is answered after it", { timeout: 120_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-dreaming-requests-")));
	const plugins = await installed(dir, ["jj", "tasks", "ideas", "dreaming"]);
	const file = join(plugins[0]!, "dreaming/contract.ts");
	const now = await readFile(file, "utf8");
	const old = now
		.replace(/(request\("review", \{\n\tversion: )2,\n\tmigrate: \{[\s\S]*?\n\t\},/, "$11,")
		.replace(
			"\tinput: ReviewInput,",
			"\tinput: obj({ count: int({ min: 1 }), url: str() }) as unknown as typeof ReviewInput,",
		);
	assert.match(old, /request\("review", \{\n\tversion: 1,\n\tinput: obj/);
	await writeFile(file, old);
	let t = await testServer({ plugins }, context);
	try {
		const ann = await owner(t, context);
		const { request } = await asServer(t, async (ctx) => {
			const things = await ctx.get(Things, {});
			return raiseAsServer(
				things,
				Version1,
				{
					workspace: await things.pi({}, ctx),
					input: { count: 2, url: "https://memento.example/editor/proposals" },
					why: "Dreaming proposed pages to Memento.",
					by: { kind: "plugin", plugin: dreamingPlugin.name, name: "Dreaming" },
					key: "review-1",
				},
				ctx,
			);
		});
		await writeFile(file, now);
		t = await t.restart(context);
		await (await t.client(ann, context)).root(async (ctx) => {
			const asked = await ctx.get(Request, { request });
			await asked.answer!({ answer: { done: true } }, ctx);
			assert.equal((await asked.read!({}, ctx)).type, Version1.name);
		}, context);
		assert.deepEqual(t.errors, []);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
