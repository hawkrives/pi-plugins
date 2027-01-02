import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});
