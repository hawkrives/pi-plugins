// A session whose agent hands plans over, for the tests and the preview.

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, ids, type owner, type TestServer, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { plainSession } from "../../mr-watch/test/setup.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";

export const FIRST = `# Rotate the session tokens

Tokens live for a year today, and nobody can end one.

## Steps

1. Add a \`tokens\` table with a hash and an expiry
2. Store the token itself, for support
3. Rotate the token on every privilege change

\`\`\`mermaid
graph TD
  A[Sign in] --> B[Make a token]
  B --> C[Keep it]
\`\`\`

## Later

Tell people which devices are signed in.
`;

export const SECOND = FIRST.replace(
	"Store the token itself, for support",
	"Store the hash of the token, never the token itself",
)
	.replace("3. Rotate", "3. End a token from the settings\n4. Rotate")
	.replace("  B --> C[Keep it]\n", "  B --> C[Keep its hash]\n")
	.replace("\n## Later\n\nTell people which devices are signed in.\n", "");

/** What an agent's script says to hand over the document named "Plan" with `markdown`, made at first and written over then. */
export const handOver = (markdown: string) =>
	callAnswer("codemode", {
		code: `const name = "Rotate the session tokens";
			const things = await tools.pi__things__workspace__things({ kind: "pi__markdown_documents__document" });
			let document = things.find((each) => each.name === name)?.thing;
			const markdown = ${JSON.stringify(markdown)};
			if (document) await tools.pi__markdown_documents__document__write({ document, markdown });
			else document = (await tools.pi__markdown_documents__document__make({ name, markdown })).document;
			return await tools.natsume__plan_review__tools__submit({ document });`,
	});

/** A session in `dir` whose agent answers with `script`; `say` sends it a message. */
export async function sessionWith(
	server: TestServer,
	as: Awaited<ReturnType<typeof owner>>,
	dir: string,
	script: readonly string[],
) {
	const session: SessionId = await server.host.root(async (root) => {
		const pi = await (await root.get(Things, {})).pi({}, root);
		return plainSession(root, pi, as.person, dir);
	}, context);
	const provider = await server.host.root(async (root) => {
		const workspace = await (await root.get(Things, {})).pi({}, root);
		return testModelProvider(server, { workspace, by: as, script: [...script] }, context);
	}, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const asPerson = async <T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await server.client(as, context)).root(use, context);
	let first = true;
	const say = (text: string) =>
		asPerson(async (ctx) => {
			const conversation = await conversationOf(session, ctx, first ? model : undefined);
			first = false;
			await withTicks(conversation, "send")!.submit(
				{ parts: [text], whenBusy: "followUp", requestId: uuidv7() },
				ctx,
			);
		});
	return { session, asPerson, say };
}
