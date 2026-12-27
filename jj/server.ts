// Contributes the jj backend to the version control plugin's reviews.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { vcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import { JJ_BACKEND } from "./backend.ts";

export default defineFacet((_host, self) => {
	vcsBackend(self, JJ_BACKEND);
});
