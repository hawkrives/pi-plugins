// A session in a test server, whose scripted model answers what it is sent.

import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type PagePerson,
	type TestServer,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

/** An answer that asks the person a question whose words must never leave. */
export const ASK = callAnswer("codemode", {
	code: 'return await tools.pi__things__workspace__ask({ question: "SECRET-QUESTION?" })',
});

/** A session named `name` whose model answers with `script`, sent a prompt whose words must never leave. */
export async function start(t: TestServer, by: PagePerson, name: string, script: string[]) {
	const pi: WorkspaceId = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by, script }, context);
	return t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name, input: { model }, by: { kind: "person", person: by.person } },
			ctx,
		);
		const session = sessionOf(made.workspace);
		const author = { kind: "person", person: by.person, name: "Ann" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text: "SECRET-PROMPT", author, requestId: name }, ctx);
		return session;
	}, context);
}
