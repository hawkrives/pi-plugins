// Asks any model of the session's providers, on the session's worker. The harness's own `Models` offers only those that
// the session's settings name, so each request is made here as the harness makes its own: with the definition the server
// gives the worker, the provider's request code, and the auth its thing gives the session's agents.

import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	type Api,
	type AssistantMessage,
	chord,
	type Model,
	mergeHeaders,
	normalizeContext,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { ModelProviderRequests } from "@earendil-works/pi-roam/v1/worker/providers";
import { WorkerDefinitions } from "../shared/definitions.ts";
import type { ReviewerModel } from "./contract.ts";

/** A verdict is one short line, after some thinking. */
const MAX_TOKENS = 4_000;

export type Source = {
	readonly session: SessionId;
	/** The model providers the session's agents hold. */
	readonly held: () => readonly InterfaceHeld<typeof ModelProvider>[];
	/** The request code of a model provider's kind. */
	readonly code: (kind: InterfaceHeld<typeof ModelProvider>["kind"]) => ModelProviderRequests | undefined;
};

export async function askModel(
	{ session, held, code }: Source,
	{ provider, model }: ReviewerModel,
	system: string,
	input: string,
	signal: AbortSignal,
	context: Context,
): Promise<AssistantMessage> {
	const thing = held().find((each) => each.thing === provider);
	const authorize = thing?.ref.authorize;
	const requests = thing && (await code(thing.kind)?.load());
	if (authorize === undefined || requests === undefined) throw new Error("This session may not use the model.");
	const found = await chord(
		async (ctx) => (await ctx.get(WorkerDefinitions, { workspace: session })).definition?.({ provider, model }, ctx),
		context,
	);
	if (found === undefined) throw new Error("This session may not use the model.");
	const { headers, ...definition } = found.definition as Model<Api>;
	const { auth, env } = await authorize(found.kind === "bound" ? { model, revision: found.revision } : {}, context);
	const merged = mergeHeaders(headers, auth.headers);
	const answer = await requests
		.streamSimple(
			{ ...definition, baseUrl: auth.baseUrl ?? definition.baseUrl, provider: requests.id },
			normalizeContext({
				systemPrompt: system,
				messages: [{ role: "user", content: input, timestamp: Date.now() }],
			}),
			{
				signal,
				maxTokens: MAX_TOKENS,
				...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
				...(merged === undefined ? {} : { headers: merged }),
				...(env === undefined ? {} : { env }),
				...(definition.reasoning ? { reasoning: "low" } : {}),
			},
		)
		.result();
	if (answer.stopReason !== "stop") throw new Error("The model didn't finish its answer.");
	return answer;
}
