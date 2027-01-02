// "Rename automatically" on a session's menu in the coding rail, and what each run of the agent's work did, on every page.

import {
	type Context,
	contribute,
	defineFacet,
	type Reference,
	Translations,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { Titles } from "./contract.ts";
import { RunDoings } from "./doings.tsx";
import { TitlesIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { titlesPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	contribute(host, titlesPlugin.id("rail"), (part) => {
		// A menu item's call gets no way to reach the server: this holds it for the page's life.
		let titles: Reference<typeof Titles> | undefined;
		part.onLive(async (ctx) => {
			titles = await ctx.get(Titles, {});
			// The hold lasts as long as this routine.
			await untilAborted(ctx);
		});
		part.contribute(CodingRailActions, [
			{
				id: titlesPlugin.id("rename"),
				title: messages.message("renameSession"),
				// Right after the rail's own Rename.
				order: 30,
				icon: TitlesIcon,
				appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name,
				run: async (row, ctx: Context) => {
					if (row.kind !== "workspace") return;
					await titles!.rename({ session: row.workspace as never }, ctx);
				},
			},
		]);
	});
	pageHold(self, RunDoings);
	self.contribute(Translations, messages.translations);
});
