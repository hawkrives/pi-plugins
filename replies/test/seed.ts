import { BACKGROUND_CONTEXT, sessionOf, until, uuidv7, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { Replies } from "../contract.ts";

const REPLIES = JSON.stringify({ key: null, replies: ["Commit it"] });

/** A session named `name` answers once, and its suggested replies are kept. */
async function answered(w: World, name: string): Promise<void> {
	const session = await w.server.host.root(async (root) => {
		const things = await root.get(Things, {});
		const pi = await things.pi({}, root);
		const provider = await testModelProvider(
			w.server,
			{ workspace: pi, by: w.person, name, script: [REPLIES, REPLIES] },
			root,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: w.person.person } as const;
		const made = { workspace: pi, name, input: { model }, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, made, root)).workspace as WorkspaceId);
	}, BACKGROUND_CONTEXT);
	await w.as(async (ctx) => {
		const at = { session, conversation: ROOT_MAIN };
		const chat = withTicks(await ctx.get(AgentConversation, at), "send")!;
		await chat.submit({ parts: ["Done?"], whenBusy: "steer", requestId: uuidv7() }, ctx);
		const held = withTicks(await ctx.get(Replies, at), "send")!;
		await until(held.suggested, (suggested) => suggested !== null, within("the replies", ctx));
	});
}

export default {
	write: (w) => answered(w, "Seeded"),
	check: (w) => answered(w, "Later"),
} satisfies Seed;
