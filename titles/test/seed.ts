import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { BACKGROUND_CONTEXT, sessionOf, uuidv7, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { Doings } from "../contract.ts";

const LINE = "1: Listed the files";

/** A session named `name` runs a command, and the line for that run is written and kept. */
async function told(w: World, name: string): Promise<void> {
	const session = await w.server.host.root(async (root) => {
		const things = await root.get(Things, {});
		const pi = await things.pi({}, root);
		// The line's request holds no answer, so it gets the first text.
		const script = [LINE, callAnswer("bash", { command: "true" }), "Done."];
		const provider = await testModelProvider(w.server, { workspace: pi, by: w.person, name, script }, root);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: w.person.person } as const;
		const made = { workspace: pi, name, input: { model }, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, made, root)).workspace as WorkspaceId);
	}, BACKGROUND_CONTEXT);
	await w.as(async (ctx) => {
		const at = { session, conversation: ROOT_MAIN };
		const conversation = await ctx.get(AgentConversation, at);
		const read = withTicks(conversation, "read")!;
		/** Sends `words` and reads the conversation until the agent has answered `answer`. */
		const send = async (words: string, answer: string): Promise<EntryRecord[]> => {
			const input = { parts: [words], whenBusy: "steer" as const, requestId: uuidv7() };
			await withTicks(conversation, "send")!.submit(input, ctx);
			for (const end = Date.now() + 30_000; Date.now() < end; await setTimeout(200)) {
				const { items } = await read.entries({ order: "ascending", limit: 100 }, ctx);
				if (JSON.stringify(items).includes(answer)) return items as EntryRecord[];
			}
			throw new Error(`no answer ${answer}`);
		};
		// The test model answers by how many answers a request holds: the first turn gets the line's text.
		await send("Hello", "Listed the files");
		const calls = (await send("List", "Done.")).flatMap((entry) => {
			const message = entry.model?.[0];
			return message?.role === "assistant" ? message.content.filter((part) => part.type === "toolCall") : [];
		});
		const call = calls[0]?.id;
		assert.ok(call, "the run's call");
		const doings = withTicks(await ctx.get(Doings, at), "send")!;
		assert.deepEqual(await doings.lines({ runs: [{ last: call, before: null }] }, ctx), ["Listed the files"]);
	});
}

export default {
	write: (w) => told(w, "Seeded lines"),
	check: (w) => told(w, "Later lines"),
} satisfies Seed;
