// Tasks 0.5.0's start request, as it was declared. Never change the shapes.

import { admin, arr, bool, obj, plugin, str } from "@earendil-works/pi-roam/v1";

export const oldPlugin = plugin("natsume.tasks");

export const StartRequest = oldPlugin.request("start", {
	version: 1,
	input: obj({
		name: str({ min: 1, max: 200 }),
		prompt: str({ min: 1, max: 20_000 }),
		sources: arr(str({ min: 1, max: 4096 }), { min: 1, max: 20 }),
	}),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
});
