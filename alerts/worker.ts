// Tells the server how the session's main run ended and how long it took. Nothing of what it did or said.

import { BACKGROUND_CONTEXT, contribute, defineFacet, reportError } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { AlertsRuns } from "./contract.ts";
import { alertsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, alertsPlugin.id("runs"), (self) => {
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const runtime = self.registry(WorkerRuntime);
		let detach = () => {};
		/** When the run under way was first seen. */
		let started: number | undefined;

		const report = (outcome: "failed" | "finished", ms: number) => {
			const { host, session } = runtime.value;
			void host
				.root(async (ctx) => (await ctx.get(AlertsRuns, {})).ended({ outcome, ms }, ctx), BACKGROUND_CONTEXT)
				.catch((error: unknown) =>
					reportError(`alerts: ${session}'s run wasn't reported`, error, BACKGROUND_CONTEXT),
				);
		};

		let watched: unknown;
		const watch = () => {
			const open = harness.value;
			if (open === undefined || open === watched) return;
			watched = open;
			detach();
			const observation = open.durable.observeCommits({
				advance: ({ changes }) => {
					const current = settings.value;
					if (current?.known !== true) return;
					const main = conversationId(current.main);
					for (const change of changes) {
						if (change.type !== "document" || change.kind !== "change") continue;
						if (change.conversationId !== main || change.record.kind !== LiveDoc.definition.kind) continue;
						const { run, runFailure } = change.value as { run?: unknown; runFailure?: { reason: string } };
						if (run !== undefined) {
							started ??= Date.now();
						} else if (started !== undefined) {
							const ms = Date.now() - started;
							started = undefined;
							// A person's own Stop is no news to them.
							if (runFailure === undefined) report("finished", ms);
							else if (runFailure.reason !== "aborted" && runFailure.reason !== "reset") report("failed", ms);
						}
					}
				},
				end: () => {},
			});
			detach = () => observation.detach();
		};
		self.on(harness, watch);
		self.open(
			async () => {
				watch();
				return null;
			},
			async () => detach(),
		);
	});
});
