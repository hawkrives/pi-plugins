// Putting a session away from a plugin's server code.

import { type Ctx, type PiRoamPrincipal, type SessionId, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";

/** Archives `session` where it is still there: its transcript stays readable by restoring it. */
export async function archive(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const things = await ctx.get(Things, {});
	const [row] = await things.archivedOf({ workspaces: [session] }, ctx);
	if (row === undefined || row.archived) return;
	const { parent } = (await ctx.get(Workspace, { workspace: session })).info.value;
	if (parent === null) return;
	const above = await ctx.get(Workspace, { workspace: parent });
	await withTicks(above, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
}
