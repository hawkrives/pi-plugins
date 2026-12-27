// What the tests do to a session as the person who holds it.

import {
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";

/** `session`'s main conversation, its agent on `model` when given. */
export async function conversationOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>, model?: ModelChoice) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	if (model !== undefined) await withTicks(agent, "configure")!.setModel({ model }, ctx);
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
