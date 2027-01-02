// On a session's worker: when the main conversation's first message goes to the model, the server is told what it said,
// and the lines a page asks for are written (`doings.ts`).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { GenerationTask, hook, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type InterfaceHeld,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Titles } from "./contract.ts";
import { saidIn } from "./conversation.ts";
import { serveDoings } from "./doings.ts";
import { titlesPlugin } from "./plugin.ts";

/** How many of a conversation's oldest entries hold its first message, if it has had no answer yet. */
const FIRST = 20;

export default defineFacet((host) => {
	let held: readonly InterfaceHeld<typeof ModelProvider>[] = [];
	serveDoings(host, () => held);
	contribute(host, titlesPlugin.id("models"), (part) => {
		thingHarness(part, ModelProvider, (things) => {
			held = things;
			return {};
		});
	});
	contribute(host, titlesPlugin.id("first"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const settings = part.registry(SessionSettings);
		part.contribute(HarnessPlugins, [
			{
				name: titlesPlugin.id("first"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async (_request, api, context) => {
							const now = settings.value;
							if (now?.known !== true || now.main !== conversationKey(api.conversationId)) return undefined;
							const { items } = await api.entries({ order: "ascending" }, FIRST, undefined, context);
							if (items.some((entry) => entry.kind === "pi.assistant")) return undefined;
							const said = items.map(saidIn).find((each) => each !== undefined)?.text;
							if (said === undefined) return undefined;
							// A title is never worth failing the answer.
							const titles = runtime.value.host.hold(Titles, {}, context);
							try {
								await titles.first({ said }, context);
							} catch (error) {
								context.abortSignal?.throwIfAborted();
								console.error("titles: the server wasn't told of a first message", error);
							} finally {
								titles.release();
							}
							return undefined;
						},
					}),
				],
			},
		]);
	});
});
