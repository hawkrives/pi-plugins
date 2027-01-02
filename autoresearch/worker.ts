// The plugin on a session's worker: the agents' tools, the loop, and the experiments as the page follows them.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	invalid,
	type PiRoamPrincipal,
	type RegistryValue,
	until,
} from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Autoresearch, AutoresearchToolsKind, type Experiment, SWITCHES } from "./contract.ts";
import { ExperimentsDoc, pause, resume, runsLeft, type Stored, shown } from "./experiments.ts";
import { GoOnTask, goOn, loopHook } from "./loop.ts";
import { autoresearchPlugin } from "./plugin.ts";
import { autoresearchTools } from "./tools.ts";
import { DESCRIPTION, INSTRUCTIONS } from "./words.ts";

type Harness = RegistryValue<OpenHarness | undefined>;

const opened = async (harness: Harness, context: Context) =>
	(await until(harness, (now) => now !== undefined && !now.closing, context))!.durable;

const nameOf = (principal: PiRoamPrincipal) => (principal.kind === "person" ? principal.name : "");

/** The experiment a person acts on: the one they see, if it is still the last. */
function lastOf(experiments: Stored[], id: string): Stored {
	const experiment = experiments.at(-1);
	if (experiment?.id !== id) throw invalid("args", "The agent has started another experiment.");
	return experiment;
}

export default defineFacet((host) => {
	contribute(host, autoresearchPlugin.id("parts"), (self) => {
		const harness = self.registry(SessionHarness);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: autoresearchPlugin.id("loop"),
				tasks: [GoOnTask],
				hooks: [
					loopHook(async (conversation, { reason, note }) => {
						const open = harness.value;
						if (open === undefined || open.closing) return;
						await open.durable.commit(async (tx) => {
							const experiment = (await tx.doc(ExperimentsDoc)).experiments.at(-1);
							if (experiment?.conversation === conversation) pause(experiment, reason, note.slice(0, 1000));
						}, BACKGROUND_CONTEXT);
					}),
				],
			}),
		]);
		switchedTools(self, AutoresearchToolsKind, autoresearchTools());
		switchesTools(self, AutoresearchToolsKind, {
			description: DESCRIPTION,
			instructions: INSTRUCTIONS,
			names: SWITCHES,
			seed: "Autoresearch",
		});
	});

	host.serve(
		Autoresearch,
		(_params, principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const experiments = self.writable<Experiment[] | null>(null);
			self.onLive(async (ctx) => {
				const durable = await opened(harness, ctx);
				// A document nobody wrote yet can't be followed.
				await durable.commit((tx) => tx.doc(ExperimentsDoc), ctx);
				const watch = (await durable.watchDoc(ExperimentsDoc, ctx))!;
				const show = () => experiments.set(watch.value.experiments.map(shown));
				watch.start(async () => show());
				show();
				try {
					await until(experiments, () => false, ctx);
				} finally {
					await watch.stop();
				}
			});
			return {
				experiments: () => self.derive([experiments], ([now]) => now),
				pause: async ({ id }, ctx) => {
					await (await opened(harness, ctx)).commit(async (tx) => {
						pause(lastOf((await tx.doc(ExperimentsDoc)).experiments, id), "person", nameOf(principal));
					}, ctx);
					return null;
				},
				resume: async ({ id, more }, ctx) => {
					const durable = await opened(harness, ctx);
					const { conversation } = lastOf((await durable.snapshot(ExperimentsDoc, ctx))!.experiments, id);
					const handle = (await durable.conversation(conversation, ctx))!;
					await durable.commit(async (tx) => {
						const experiment = lastOf((await tx.doc(ExperimentsDoc)).experiments, id);
						if (experiment.state !== "paused") throw invalid("args", "The experiment isn't paused.");
						if (runsLeft(experiment) + more < 1) throw invalid("args", "It has no runs left.");
						resume(experiment, more);
						await handle.admit(
							tx,
							goOn(shown(experiment), `${id}:${experiment.runs.length}:${experiment.maxRuns}`),
						);
					}, ctx);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(Autoresearch) },
	);
});
