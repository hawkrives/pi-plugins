// The plugin on a session's worker: `bash` wrapped for every conversation, the tasks that look after its commands, and
// the agents' tools for them.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { bashWrap } from "./bash.ts";
import { BackgroundingToolsKind, SWITCHES } from "./contract.ts";
import { backgroundingPlugin } from "./plugin.ts";
import type { Sources } from "./sources.ts";
import { backgroundingTools, DESCRIPTION } from "./tools.ts";
import { watcher } from "./watcher.ts";

export default defineFacet((host) => {
	// Registries are read from an object's `self`, so the parts come from a host-lifetime object of their own.
	contribute(host, backgroundingPlugin.id("parts"), (self) => {
		const replaced = new AbortController();
		self.onLive(
			(ctx) =>
				new Promise<void>((ended) => {
					ctx.abortSignal!.addEventListener(
						"abort",
						() => {
							replaced.abort();
							ended();
						},
						{ once: true },
					);
				}),
		);
		const sources: Sources = {
			session: self.registry(WorkerRuntime).value.session,
			harness: self.registry(SessionHarness),
			settings: self.registry(SessionSettings),
			replaced: replaced.signal,
		};
		const watches = watcher(sources);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: backgroundingPlugin.id("bash"),
				tasks: [watches],
				wraps: [bashWrap(sources, watches)],
			}),
		]);
		switchedTools(self, BackgroundingToolsKind, backgroundingTools(sources));
		switchesTools(self, BackgroundingToolsKind, { description: DESCRIPTION, names: SWITCHES, seed: "Backgrounding" });
	});
});
