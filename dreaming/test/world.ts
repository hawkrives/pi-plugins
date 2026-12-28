// What the tests set up on a real Pi: the model stand-in as a provider, sessions in places, and what is said in them.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

export const asServer = <T>(t: TestServer, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);

export const piOf = (t: TestServer) => asServer(t, async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));

/** Makes the model stand-in at `url` a provider of the server, from its models.json; the provider's id. */
export async function stubProvider(t: TestServer, url: string): Promise<ProviderId> {
	const stub = { baseUrl: url, api: "openai-completions", apiKey: "model-key", models: [{ id: "stub-1" }] };
	await writeFile(join(t.dataDir, "models.json"), JSON.stringify({ providers: { stub } }));
	const pi = await piOf(t);
	return asServer(t, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: pi, kind: "pi.providers.compatible" as never, from: "" });
		const list = await until(things.list, (now) => now.rows.length > 0, within("the kept provider", ctx));
		return list.rows[0]!.thing as never;
	});
}

/** A project named `name` and a session in it, both `person`'s. */
export async function sessionIn(t: TestServer, person: PersonId, name: string, folder: string) {
	const pi = await piOf(t);
	return asServer(t, async (ctx) => {
		const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing;
		const machine = (await until(device, (id) => id !== "", within("this device", ctx))) as MachineId;
		const location = { machine, folder: folder as FolderPath };
		const by = { kind: "person", person } as const;
		const things = await ctx.get(Things, {});
		const made = await makeWorkspace(things, Project, { workspace: pi, name, input: location, by }, ctx);
		const session = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: made.workspace,
				name: `${name} talk`,
				input: { location: { kind: "folder", location } },
				by,
			},
			ctx,
		);
		return { project: made.workspace as WorkspaceId, session: sessionOf(session.workspace) };
	});
}

let turn = 0;

/** `ctx`'s person types `words` into the session, whose agent answers by the test model `faux`. */
export async function say(
	ctx: Ctx<PiRoamPrincipal>,
	session: SessionId,
	faux: ProviderId,
	words: string,
	name = "faux-1",
) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (now) => now.rows.length > 0, within("the agent", ctx))).rows;
	const thing = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(thing.main, (key) => key !== null, within("a conversation", ctx)))!;
	const conversation = await ctx.get(AgentConversation, { session, conversation: main });
	const model = { provider: faux, model: ids.model(name), thinking: "off" } as const;
	await withTicks(thing, "configure")!.setModel({ model }, ctx);
	await withTicks(conversation, "send")!.submit(
		{ parts: [words], whenBusy: "followUp", requestId: `turn-${turn++}` },
		ctx,
	);
}
