// What reaches the engine: the owner's page, a session's worker, and the push worker a device fetches.

import { allow, constant, contribute, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { admitOwner, Http } from "@earendil-works/pi-roam/v1/server";
import { Alerts, AlertsRuns } from "./contract.ts";
import { Engine, serveEngine } from "./engine.ts";
import { alertsPlugin } from "./plugin.ts";
import { PUSH_WORKER, PUSH_WORKER_PATH } from "./push-worker.ts";

export default defineFacet((host) => {
	serveEngine(host);
	// Held from the start: it watches whether or not a page is open.
	contribute(host, alertsPlugin.id("watch"), (self) => {
		self.get(Engine, {});
	});
	contribute(host, alertsPlugin.id("push-worker"), (self) => {
		self.contribute(Http, {
			routes: {
				// The script holds nothing private, and a browser fetches it without the page's sign-in.
				[`GET ${PUSH_WORKER_PATH}`]: {
					public: true,
					handler: async () => {
						const bytes = new TextEncoder().encode(PUSH_WORKER);
						return {
							kind: "bytes",
							mime: "text/javascript; charset=utf-8",
							size: bytes.length,
							read: async (offset, length) => bytes.subarray(offset, offset + length),
							headers: { "Cache-Control": "no-cache" },
						};
					},
				},
			},
		});
	});

	host.serve(
		Alerts,
		(_params, _principal, _admitted, self) => {
			const engine = self.get(Engine, {});
			return {
				view: self.derive([engine.view], ([view]) => view),
				connect: (device, ctx) => engine.connect(device, ctx),
				remove: (args, ctx) => engine.remove(args, ctx),
				configure: (settings, ctx) => engine.configure(settings, ctx),
				test: (ctx) => engine.test(ctx),
				looking: (args, ctx) => engine.looking(args, ctx),
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		AlertsRuns,
		({ ...params }, _principal, { session }, self) => {
			void params;
			const engine = self.get(Engine, {});
			return { ended: (args, ctx) => engine.ended({ session, ...args }, ctx) };
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("alerts: only a session's worker reports its runs"),
				),
		},
	);
});
