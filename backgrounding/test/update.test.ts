// What becomes of a command when the plugin is updated while it runs. A test of its own, with a copy of the plugin to
// edit: commands run for hours, and the code that watches them must not be the one from before the update.

import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { installed } from "../../tasks/test/installed.ts";
import { bash, closeSessions, session, world } from "./world.ts";

test("a command is still told of after an update that changes what is stored", async () => {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-backgrounding-update-")));
	const [copy] = await installed(dir, ["backgrounding"]);
	const w = await world([copy!]);
	try {
		const s = await session(w, [bash("sleep 20; echo from before", { run_in_background: true })]);
		await s.ask();

		const file = join(copy!, "backgrounding/commands.ts");
		const code = await readFile(file, "utf8");
		const edited = code.replace("version: 2,", "version: 3,");
		assert.notEqual(edited, code);
		await writeFile(file, edited);
		await w.server.apply(context);
		await s.h.reload(context);

		// The new code writes, so what is stored is of its version from here on.
		s.respond([bash("echo from after", { run_in_background: true })]);
		await s.ask("another");
		assert.match(await s.told(/Command: echo from after/), /exit code 0/);
		assert.ok(!s.heard.some((text) => /Command: sleep 20/.test(text)), "the first command still runs");
		assert.match(await s.told(/Command: sleep 20/), /exit code 0[\s\S]*from before/);
		assert.deepEqual(s.h.errors, []);
	} finally {
		await closeSessions();
		await w.close();
		await rm(dir, { recursive: true, force: true });
	}
});
