// The agents' one tool: to show the people in the session a pull request, merge request, or issue.

import { contribute, defineFacet, invalid, obj, str } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import { pullsPlugin } from "./plugin.ts";
import { labelOf, parseLink, shownOf } from "./target.ts";

const open = defineTool({
	name: "natsume__pulls__pane__open",
	description:
		"Opens a pull request, merge request, or issue on GitHub or GitLab beside the conversation, for the people who have " +
		"this session open, without taking their focus. They see its text, comments, diff, and checks, and can send you " +
		"parts of it. It answers nothing of what it says: read it yourself another way.",
	parameters: obj({ url: str({ min: 1, max: 2000 }) }),
	structuredOutputSchema: obj({ opened: str() }),
	replay: "safe",
	execute: async ({ url }, _api, context) => {
		const ref = parseLink(url);
		if (ref === undefined) {
			throw invalid("args", "pulls: give the whole link of a pull request, merge request, or issue");
		}
		const shown = { part: pullsPlugin.id("pane"), value: shownOf(ref) };
		await chord(async (ctx) => (await ctx.get(Shows, {})).showPart(shown, ctx), context);
		return answered({ opened: labelOf(ref) });
	},
});

export default defineFacet((host) => {
	contribute(host, pullsPlugin.id("tools"), (self) => {
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: pullsPlugin.id("agent"),
				namespace: {
					name: "natsume__pulls__pane",
					description: "Pull requests: show the people in the session a pull request, merge request, or issue.",
				},
				tools: [open],
			}),
		]);
	});
});
