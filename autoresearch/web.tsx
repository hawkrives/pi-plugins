// The plugin on the page: the experiments beside a session, and the tools' switches in a place's Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { AutoresearchToolsKind, SWITCHES } from "./contract.ts";
import { AutoresearchPane } from "./contract.web.ts";
import { AutoresearchIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { AutoresearchPaneView } from "./pane.tsx";

/** The experiment shown; none: the last. */
const experimentRoute: RouteShape<string | undefined> = {
	parse: ([id, ...rest]) => (rest.length > 0 ? undefined : { value: id, inner: [] }),
	format: (id) => (id === undefined ? [] : [id]),
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({
			token: AutoresearchPane,
			title: messages.message("title"),
			icon: AutoresearchIcon,
			component: AutoresearchPaneView,
			route: experimentRoute,
		}),
	]);
	switchesPage(self, AutoresearchToolsKind, {
		makeRow: CheckRow,
		title: messages.message("title"),
		icon: AutoresearchIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			start: { label: messages.message("toolStart") },
			run: { label: messages.message("toolRun") },
			status: { label: messages.message("toolStatus") },
			finish: { label: messages.message("toolFinish") },
		},
	});
});
