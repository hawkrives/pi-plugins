// A task's own user: this computer, as a user that systemd makes for the task alone (`DynamicUser`). It is a machine
// like any other to Pi, so the agent's tools, its terminals, Files and the Changes tab run there.
//
// The units are the host's (README.md, "A user of its own"): a socket `pi-task@<id>.socket` that only Pi's user may
// open, a service that lasts and answers each connection with a pi-env daemon of its own, and
// `pi-task-remove@<id>.service`, which stops both and deletes the user's files.

import { execFile } from "node:child_process";
import { createConnection } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Connection } from "@earendil-works/pi-roam/v1/server";
import { tasksPlugin } from "./plugin.ts";

/** The folder of the units' sockets, which the host sets where it has the units; none: no task gets a user here. */
export const socketFolder = (): string | undefined => process.env.PI_TASK_SOCKETS || undefined;

/** The unit's instance: the random end of the machine's id. */
const instanceOf = (machine: string) => machine.replaceAll("-", "").slice(-12);

export function socketOf(machine: string): string {
	const folder = socketFolder();
	if (folder === undefined) throw new Error("tasks: this computer has no units for a task's own user");
	return join(folder, `${instanceOf(machine)}.sock`);
}

const systemctl = (...args: string[]) => promisify(execFile)("systemctl", ["--no-ask-password", ...args]);

/** Starts the machine's socket; nothing happens when it listens. Its service starts at the first connection. */
export async function startUnit(machine: string): Promise<void> {
	await systemctl("start", `pi-task@${instanceOf(machine)}.socket`);
}

/** Stops all that the task runs and deletes its files. Safe to repeat. */
export async function removeUnit(machine: string): Promise<void> {
	// The units went away with the host's configuration: nothing here can reach what is left.
	if (socketFolder() === undefined) return;
	await systemctl("start", `pi-task-remove@${instanceOf(machine)}.service`);
}

/** What a pi-env `Connection` to the unit behind `path` is made with. A daemon's token goes first, as a line. */
export function overSocket(path: string): ConstructorParameters<typeof Connection>[0] {
	return {
		transport: (token, events, signal) =>
			new Promise((resolve, reject) => {
				const socket = createConnection({ path, signal });
				socket.once("error", reject);
				socket.once("connect", () => {
					socket.off("error", reject);
					socket.on("error", (error) => events.log(String(error)));
					socket.on("data", (chunk) => events.data(chunk));
					const closed = new Promise<void>((done) => socket.once("close", () => done()));
					void closed.then(() => events.end("the task's unit closed the connection"));
					socket.write(`${token}\n`);
					resolve({
						write: (data) => void socket.write(data),
						close: () => {
							socket.end();
							setTimeout(() => socket.destroy(), 1000).unref();
							return closed;
						},
					});
				});
			}),
	};
}

/** The file namespace of a task's machine: the same on the server and in workers. */
export const filesOf = (machine: string) => `${tasksPlugin.name}:${machine}`;
