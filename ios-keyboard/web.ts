// The page facet: fits the page to the keyboard while the plugin is loaded.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { fitToKeyboard } from "./fit.ts";
import { iosKeyboardPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, iosKeyboardPlugin.id("page"), (self) => {
		self.open(
			async () => fitToKeyboard(),
			(stop) => stop(),
		);
	});
});
