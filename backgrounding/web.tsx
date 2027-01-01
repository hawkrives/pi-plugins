// The tools' switches in a place's Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { BackgroundingToolsKind, SWITCHES } from "./contract.ts";
import { BackgroundingIcon } from "./icon.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, BackgroundingToolsKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: BackgroundingIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			list: { label: messages.message("toolList") },
			wait: { label: messages.message("toolWait") },
			stop: { label: messages.message("toolStop") },
			check_ins: { label: messages.message("toolCheckIns") },
		},
	});
});
