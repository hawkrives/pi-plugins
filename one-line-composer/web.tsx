// The page facet: the composer is one line high while the plugin is loaded, with a button for the row under it.

import { IconButton } from "@earendil-works/elanor-react";
import { contribute, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useSyncExternalStore } from "react";
import { followRow, oneLine, rowShown, toggleRow } from "./layout.ts";
import { messages } from "./messages.ts";
import { oneLineComposerPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	contribute(host, oneLineComposerPlugin.id("page"), (page) => {
		page.open(
			async () => oneLine(),
			(stop) => stop(),
		);
	});
	composerPart(self, { slot: "controls", part: oneLineComposerPlugin.id("row"), component: RowButton });
	self.contribute(Translations, messages.translations);
});

/** Shows and hides the row under the box: model, where it works, context and cost. */
function RowButton() {
	const { t } = useMessages(messages);
	const shown = useSyncExternalStore(followRow, rowShown);
	return (
		<IconButton
			aria-expanded={shown}
			aria-label={t(shown ? "hide" : "show")}
			data-one-line-toggle=""
			density="compact"
			hierarchy="tertiary"
			onClick={toggleRow}
		>
			{shown ? <ExpandLessIcon /> : <ExpandMoreIcon />}
		</IconButton>
	);
}
