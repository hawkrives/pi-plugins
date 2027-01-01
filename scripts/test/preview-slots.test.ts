import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { abandoned, claim, PORTS, slots } from "../preview/slots.ts";

test("each checkout gets a preview of its own, until the ports run out", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-preview-slots-"));
	try {
		const root = join(dir, "previews");
		const checkouts = PORTS.map((port) => join(dir, `checkout-${port}`));
		for (const checkout of checkouts) mkdirSync(checkout);
		assert.deepEqual(
			checkouts.map((checkout) => claim(root, checkout)?.port),
			[...PORTS],
		);
		assert.equal(claim(root, checkouts[1]!)?.port, PORTS[1], "a checkout keeps its preview");
		assert.equal(claim(root, join(dir, "another")), undefined);

		assert.deepEqual(abandoned(root), []);
		rmSync(checkouts[1]!, { recursive: true });
		const [gone, ...others] = abandoned(root);
		assert.deepEqual([gone?.port, others], [PORTS[1], []]);
		rmSync(gone!.dir, { recursive: true });
		assert.equal(claim(root, join(dir, "another"))?.port, PORTS[1]);

		// A start cut off before it wrote whose it is still holds its port.
		rmSync(join(root, String(PORTS[0]), "repository"));
		assert.equal(slots(root).find(({ port }) => port === PORTS[0])?.repository, "");
		assert.equal(claim(root, join(dir, "one more")), undefined);
	} finally {
		rmSync(dir, { recursive: true });
	}
});
