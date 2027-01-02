// One half of the upgrade check, run from a copy of one commit: starts its plugins on the data folder, and runs each
// seed it is given.
//
// node --import @earendil-works/pi-roam/v1/testing/register phase.ts <work folder> write|check:<seed file>...

import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type Seed, worldOf } from "./world.ts";

const [work, ...seeds] = process.argv.slice(2) as [string, ...string[]];
process.env.PI_MR_WATCH_TIME_SCALE = "0.02";

const server = await testServer(
	// The test model is there for the seeds that need a session to answer.
	{ plugins: [join(work, "package"), TEST_MODEL_PROVIDER], dataDir: join(work, "data") },
	context,
);
let failed = false;
const fail = (what: string, error: unknown) => {
	failed = true;
	console.error(`✖ ${what}:`, error);
};
try {
	const world = await worldOf(server, join(work, "scratch"));
	for (const each of seeds) {
		const half = each.startsWith("write:") ? "write" : "check";
		const file = each.slice(half.length + 1);
		const name = file.split("/").at(-3)!;
		try {
			const seed = ((await import(pathToFileURL(file).href)) as { default: Seed }).default;
			await seed[half](world);
			console.log(`✔ ${name}: ${half}`);
		} catch (error) {
			fail(`${name}: ${half}`, error);
		}
	}
	try {
		assert.deepEqual(server.errors, []);
	} catch {
		fail("the server reported errors", server.errors);
	}
} finally {
	// Not `close`, which removes the data.
	await server.stop(context);
}
process.exit(failed ? 1 : 0);
