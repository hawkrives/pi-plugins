// The creatures and the one-line readings, as plain data.
import assert from "node:assert/strict";
import { it } from "node:test";
import { COLORS, creatureOf } from "../creature.ts";
import { doingOf, plain } from "../doing.ts";
import { folderIn } from "../folder.ts";
import { appOfPlace } from "../others.ts";

const id = (n: number) => `01a2a691-d5db-7029-934a-${n.toString(16).padStart(12, "0")}`;

it("gives a session the same creature every time, and different sessions different ones", () => {
	assert.equal(creatureOf(id(1)), creatureOf(id(1)));
	const looks = new Set(Array.from({ length: 200 }, (_, n) => JSON.stringify({ ...creatureOf(id(n)), beat: 0 })));
	assert.ok(looks.size > 150, `${looks.size} of 200 differ`);
	const colors = new Set(Array.from({ length: 200 }, (_, n) => creatureOf(id(n)).color));
	assert.equal(colors.size, COLORS.length);
});

it("draws every creature inside its grid, mirrored, with eyes and two steps", () => {
	for (let n = 0; n < 300; n++) {
		const { body, eyes, lids, steps } = creatureOf(id(n));
		for (const path of [body, eyes, lids, ...steps]) {
			assert.notEqual(path, "");
			let covered = 0;
			for (const [, x, y, width] of path.matchAll(/M(\d+) ([\d.]+)h(\d+)/g)) {
				assert.ok(Number(x) + Number(width) <= 8 && Number(y) < 8, path);
				// A run's mirror is a run: their middles weigh the same on either side.
				covered += (Number(x) + Number(width) / 2 - 4) * Number(width);
			}
			assert.equal(covered, 0, path);
		}
		assert.notEqual(steps[0], steps[1]);
	}
});

const view = (...content: readonly object[]) => ({
	entries: content.map((message) => ({ model: [message] })),
});

it("says what an agent does or said, and nothing before it did either", () => {
	assert.equal(doingOf(null), undefined);
	assert.equal(doingOf(view({ role: "user", content: "Go" })), undefined);
	const call = (name: string, args: object) => ({
		role: "assistant",
		content: [
			{ type: "text", text: "Let me look." },
			{ type: "toolCall", name, arguments: args },
		],
	});
	assert.deepEqual(doingOf(view(call("read", { path: "src/a/drawer.ts" }))), {
		kind: "does",
		verb: "reading",
		what: "drawer.ts",
	});
	assert.deepEqual(doingOf(view(call("bash", { command: "npm test\necho done" }))), {
		kind: "does",
		verb: "running",
		what: "npm test",
	});
	assert.deepEqual(doingOf(view(call("codemode", { code: "x" }))), { kind: "script" });
	assert.deepEqual(doingOf(view(call("web_search", {}))), { kind: "does", verb: "using", what: "web search" });
	// A result after the call doesn't hide it; a new input does.
	assert.equal(doingOf(view(call("bash", { command: "ls" }), { role: "toolResult", content: [] }))?.kind, "does");
	assert.equal(doingOf(view(call("bash", { command: "ls" }), { role: "user", content: "Stop" })), undefined);
});

it("takes the marks off an answer's first words", () => {
	assert.equal(
		plain("## Done\n\n- The **drawer** opens in [one frame](https://x.y).\n\n```ts\ncode\n```"),
		"Done The drawer opens in one frame.",
	);
	assert.equal(plain("a_b `c`"), "ab c");
	assert.ok(plain("word ".repeat(200)).length <= 300);
});

it("knows another app's place by its kind", () => {
	const apps = ["pi.home.app", "tung.studio.home", "tung.tutor.app"];
	assert.equal(appOfPlace("tung.tutor.space", apps), "tung.tutor.app");
	assert.equal(appOfPlace("pi.coding.project", apps), undefined);
	assert.equal(appOfPlace("tung.tutoring.space", apps), undefined, "a longer name is another plugin's");
	assert.equal(appOfPlace("acme.team.team", apps), undefined, "a plugin without an app leaves its places to Coding");
	assert.equal(appOfPlace("odd", apps), undefined);
});

it("calls a terminal by its folder where a shell says more", () => {
	assert.equal(folderIn("tung@Tungs-Mac-mini: ~/workspace/pi-roam-plugins"), "pi-roam-plugins");
	assert.equal(folderIn("tung@mac:/srv/my shop/ · 2"), "my shop · 2");
	assert.equal(folderIn("tung@mac: ~"), "~");
	assert.equal(folderIn("tung@mac: / · 1"), "/ · 1");
	// Anything else is a program's own name for it.
	for (const name of ["npm run dev", "zsh", "vim a@b.md", "Terminal 2", "ssh tung@mac"])
		assert.equal(folderIn(name), undefined);
});
