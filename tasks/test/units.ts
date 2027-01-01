// Stand-ins for what a host has: `systemctl` with a unit for each task's own user, here the test's own user with a home
// of its own, and `gh`. What the real units keep apart is tested where they are made (README.md, "A user of its own").

import { readdirSync, readFileSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

const DAEMON = fileURLToPath(
	new URL(
		`../../node_modules/@earendil-works/pi-env/bin/pi-env-${process.platform}-${process.arch}/pi-env`,
		import.meta.url,
	),
);

const SYSTEMCTL = `#!${process.execPath}
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const [, verb, ...rest] = process.argv.slice(2);
const dir = process.env.PI_TASK_SOCKETS;
fs.appendFileSync(dir + "/log", process.argv.slice(2).join(" ") + "\\n");
for (const unit of rest) {
	const [, kind, id] = /^(pi-task|pi-task-remove)@([0-9a-f]{12})\\.(?:socket|service)$/.exec(unit);
	const at = dir + "/" + id;
	if (verb !== "start") process.exit(1);
	if (kind === "pi-task" && !fs.existsSync(at + ".sock")) {
		fs.mkdirSync(at + ".home", { recursive: true });
		const child = spawn(process.execPath, [dir + "/relay.cjs", at], { detached: true, stdio: "ignore" });
		fs.writeFileSync(at + ".pid", String(child.pid));
		child.unref();
		while (!fs.existsSync(at + ".sock")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
	}
	if (kind === "pi-task-remove") {
		try { process.kill(-Number(fs.readFileSync(at + ".pid", "utf8")), "SIGKILL"); } catch {}
		for (const end of [".pid", ".sock", ".home"]) fs.rmSync(at + end, { recursive: true, force: true });
	}
}
`;

const RELAY = `const { spawn } = require("node:child_process");
const at = process.argv[2];
require("node:net").createServer((socket) => {
	socket.on("error", () => {});
	let head = Buffer.alloc(0);
	const first = (chunk) => {
		head = Buffer.concat([head, chunk]);
		const end = head.indexOf(10);
		if (end < 0) return;
		socket.off("data", first);
		const daemon = spawn(${JSON.stringify(DAEMON)}, ["serve", "--token", head.subarray(0, end).toString()], {
			// A user with no configuration but its own.
			env: { PATH: process.env.PATH, HOME: at + ".home" },
			stdio: ["pipe", "pipe", "ignore"],
		});
		daemon.stdin.on("error", () => {});
		daemon.stdin.write(head.subarray(end + 1));
		socket.pipe(daemon.stdin);
		daemon.stdout.pipe(socket);
	};
	socket.on("data", first);
}).listen(at + ".sock");
`;

const GH = `#!${process.execPath}
const fs = require("node:fs");
const file = process.env.PI_TASK_SOCKETS + "/pulls";
const args = process.argv.slice(2);
if (args[1] === "create") fs.appendFileSync(file, JSON.stringify(args) + "\\n");
else if (fs.existsSync(file)) console.log(JSON.stringify({ url: "https://example.com/pull/1", state: "OPEN" }));
else process.exit(1);
`;

/**
 * Waits until a new Pi has made its coding tools. A session is cut off from what comes down to it later, so a task made
 * before them would have none.
 */
export async function codingTools(server: TestServer): Promise<void> {
	await server.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: "pi.tools.coding" as never });
		await until(thing, (id) => id !== "", within("the coding tools", ctx));
	}, context);
}

/** Gives this process the stand-ins, in `dir`; answers the folder of the units' files and how to take them back. */
export async function units(dir: string): Promise<{ folder: string; restore: () => void }> {
	const [bin, folder] = [join(dir, "bin"), join(dir, "units")];
	await mkdir(bin, { recursive: true });
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, "relay.cjs"), RELAY);
	for (const [name, text] of [
		["systemctl", SYSTEMCTL],
		["gh", GH],
	] as const) {
		await writeFile(join(bin, name), text);
		await chmod(join(bin, name), 0o755);
	}
	const before = { PATH: process.env.PATH, PI_TASK_SOCKETS: process.env.PI_TASK_SOCKETS };
	process.env.PATH = `${bin}${delimiter}${before.PATH}`;
	process.env.PI_TASK_SOCKETS = folder;
	return {
		folder,
		restore: () => {
			for (const name of readdirSync(folder).filter((each) => each.endsWith(".pid"))) {
				try {
					process.kill(-Number(readFileSync(join(folder, name), "utf8")), "SIGKILL");
				} catch {
					// It is gone.
				}
			}
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		},
	};
}
