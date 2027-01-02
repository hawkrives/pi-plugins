// What MR watch tells `tung.replies` of a task's session: the buttons that fit, facts for the model that picks them, and
// whether the session must stay out of the Archive. With Replies off nothing reads it.

import {
	type Ctx,
	contribute,
	type FacetHost,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ArchiveHolds, SessionActions, SessionLines } from "../replies/contract.server.ts";
import { MrWatchKind, type SessionWork } from "./contract.ts";
import { FINISH_TASK, mrWatchPlugin, OPEN_REQUEST, VIEW_REQUEST } from "./plugin.ts";

const NOTHING: SessionWork = { ready: false, facts: [], holds: false };

async function workOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<SessionWork> {
	const thing = (await ctx.get(OneThing, { kind: MrWatchKind.name })).thing.value;
	if (thing === "") return NOTHING;
	const found = await ctx.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
	return withTicks(found, "manage")!.sessionWork({ session }, ctx);
}

export function tellReplies(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, mrWatchPlugin.id("replies"), (self) => {
		self.contribute(SessionActions, [
			{
				id: OPEN_REQUEST,
				says: "Has the agent open a pull or merge request for this task's finished work. The session stays until that is merged.",
				ends: true,
				idle: true,
				fits: async (session, ctx) => (await workOf(session, ctx)).open !== undefined,
			},
			{
				id: VIEW_REQUEST,
				says: "Shows the user this task's open pull or merge request, where they review it.",
				fits: async (session, ctx) => (await workOf(session, ctx)).request !== undefined,
			},
			{
				id: FINISH_TASK,
				says: "Finishes this task, once the user confirms: removes its folder and archives the session. Its work has merged.",
				ends: true,
				idle: true,
				fits: async (session, ctx) => (await workOf(session, ctx)).ready,
			},
		]);
		self.contribute(SessionLines, { lines: async (session, ctx) => (await workOf(session, ctx)).facts });
		self.contribute(ArchiveHolds, { holds: async (session, ctx) => (await workOf(session, ctx)).holds });
	});
}
