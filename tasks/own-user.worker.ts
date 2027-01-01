// A task's own user on the session's worker: what its agents' tools run on.

import { existsSync } from "node:fs";
import { type Context, contribute, type defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	Connection,
	type ConnectionFetch,
	chord,
	connectionFetch,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { OwnUser, type OwnUserId, OwnUserUnits } from "./contract.ts";
import { filesOf, overSocket, socketOf } from "./own-user.ts";
import { tasksPlugin } from "./plugin.ts";

type Facet = Parameters<Parameters<typeof defineFacet>[0]>;
type Kept = { readonly connection: Connection; readonly http: ConnectionFetch };

export function ownUserEnvs(host: Facet[0], self: Facet[1]): void {
	thingHarness(self, OwnUser);
	contribute(host, tasksPlugin.id("own-user-envs"), (part) => {
		const all = part.open(
			async () => new Map<string, Kept>(),
			(opened) => {
				for (const { connection, http } of opened.values()) {
					http.close();
					connection.close();
				}
			},
		);
		const on = async (machine: string, workspace: WorkspaceId, context: Context): Promise<Kept> => {
			const path = socketOf(machine);
			// The server is asked only when the unit is gone: Pi also looks up environments where nothing can be asked.
			if (!existsSync(path)) {
				await chord(
					async (ctx) =>
						(await ctx.get(OwnUserUnits, { workspace, machine: machine as OwnUserId })).start({}, ctx),
					context,
				);
			}
			const known = all.value.get(machine);
			if (known !== undefined) return known;
			const connection = new Connection(overSocket(path));
			const made = { connection, http: connectionFetch(connection) };
			all.value.set(machine, made);
			return made;
		};
		part.contribute(MachineEnvs, [
			{
				kind: OwnUser.name,
				env: async (machine, workspace, { folder }, context) => {
					const { connection } = await on(machine, workspace, context);
					return new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: folder });
				},
				process: async (machine, workspace, { folder }, options, context) =>
					openProcess((await on(machine, workspace, context)).connection, { ...options, cwd: folder }),
				fetch: async (machine, workspace, input, init, context) =>
					(await on(machine, workspace, context)).http.fetch(input, init),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await (await on(machine, workspace, context)).connection.info(context.abortSignal)),
			},
		]);
	});
}
