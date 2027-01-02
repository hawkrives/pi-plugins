// A task's own user on the server: its machine, and what its session is cut off from.

import {
	type Admission,
	allow,
	type Ctx,
	constant,
	contribute,
	deny,
	type FacetHost,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	Connection,
	callerOfPrincipal,
	connectionFetch,
	givesTo,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	keptTerminals,
	MachineHosts,
	machineAvailable,
	machineGone,
	machineStatus,
} from "@earendil-works/pi-roam/v1/server/environments";
import { OwnUser, OwnUserUnits } from "./contract.ts";
import { filesOf, overSocket, removeUnit, socketOf, startUnit } from "./own-user.ts";
import { tasksPlugin } from "./plugin.ts";
import { refused } from "./run.ts";

const NOT_WORKING: Admission<never> = deny("tasks: not an agent working as this task's user");
const WORKING: Admission<Record<string, never>> = allow({});

export function serveOwnUsers(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, OwnUser, {
		implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }),
		deleted: async (machine, ctx) => {
			await machineGone(machine, ctx);
			await removeUnit(machine);
		},
	});
	host.serve(
		OwnUserUnits,
		({ machine }) => ({
			start: async () => {
				await startUnit(machine);
				return null;
			},
		}),
		{
			admit: ({ workspace, machine }, principal, self) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "agent") return constant(NOT_WORKING);
				return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
					const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
					return answer?.kind === OwnUser.name && machineAvailable(caller, answer) ? WORKING : NOT_WORKING;
				});
			},
		},
	);
	contribute(host, tasksPlugin.id("own-user-connector"), (self) => {
		self.contribute(MachineHosts, {
			kind: OwnUser.name,
			connect: async (machine, context) => {
				await startUnit(machine);
				const connection = new Connection(overSocket(socketOf(machine)));
				try {
					const info = await connection.info(context.abortSignal);
					const env = new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: "/" });
					const home = await placedFolder(env, info.home, context);
					if (!home.ok) throw home.error;
					const http = connectionFetch(connection);
					return {
						host: {
							env,
							home: home.value,
							hidden: [],
							platform: "posix",
							uploads: remoteUploadsDir(info),
							terminals: keptTerminals(connection),
							fetch: http.fetch,
						},
						close: () => {
							http.close();
							connection.close();
						},
					};
				} catch (error) {
					connection.close();
					throw error;
				}
			},
		});
	});
}

/**
 * What comes down to a session whose task has its own user: model providers, and Pi's kinds and ours that do nothing as
 * the person. Any other kind may: a plugin's tools run in Pi, so what isn't known stays out until a person enables it in
 * the session's Settings.
 */
const OURS = [tasksPlugin.name, "natsume.ideas", "natsume.autocompact"];
/** Of Pi's kinds: other sessions' agents, programs and sign-ins the server holds, its plugins, ports on this device. */
const NOT = ["pi.agent-to-agent", "pi.mcp", "pi.control", "pi.ports"];

export function comesDown(kind: string, face: string): boolean {
	if (face === Machine.name) return false;
	if (face === ModelProvider.name) return true;
	const plugin = kind.slice(0, kind.lastIndexOf("."));
	return OURS.includes(plugin) || (plugin.startsWith("pi.") && !NOT.includes(plugin));
}

/** The MCP servers Pi runs that come down to `workspace`, a session, hidden ones too, nearest first. */
export async function mcpServersAbove(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const held = await ctx.get(ThingsList, { workspace, kind: McpServerKind.name, from: "above" });
	return (await until(held.list, () => true, ctx)).rows;
}

/** Lets `workspace`, a session cut off from this device, have `thing` after all. */
export async function unfence(workspace: WorkspaceId, thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const hide = withTicks(await ctx.get(Workspace, { workspace }), "hide");
	if (hide === undefined) throw refused("the session can't be given the server");
	await hide.hideThing({ thing, shown: true }, ctx);
}

/** Cuts `workspace`, a session, off from what comes down to it, but `comesDown`; what is made above later, too. */
export async function fence(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const hide = withTicks(await ctx.get(Workspace, { workspace }), "hide");
	if (hide === undefined) throw refused("the session can't be cut off from this device");
	await hide.setShowsThings({ shown: false }, ctx);
	const above = async () => {
		const held = await ctx.get(ThingsList, { workspace, kind: "" as KindName, from: "above" });
		return (await until(held.list, () => true, ctx)).rows;
	};
	for (const { thing, kind, implements: face, hidden } of await above()) {
		// Some kinds come down to a quiet place too: each is hidden by itself.
		if (comesDown(kind, face) === hidden) await hide.hideThing({ thing, shown: hidden }, ctx);
	}
	const still = (await above()).filter((row) => !row.hidden && !comesDown(row.kind, row.implements));
	if (still.length > 0) throw refused(`the session still sees ${still.map(({ name }) => name).join(", ")}`);
}
