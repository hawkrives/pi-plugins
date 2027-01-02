// The menu on every page, and its hand in every composer.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ComposerHand } from "./composers.ts";
import { SelectionMenu } from "./menu.tsx";
import { messages } from "./messages.ts";
import { selectionPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pageHold(self, SelectionMenu);
	composerPart(self, { slot: "below", part: selectionPlugin.id("hand"), component: ComposerHand });
	self.contribute(Translations, messages.translations);
});
