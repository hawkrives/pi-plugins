// The plugin on the page: the review beside a session, a sent one in the transcript, and a handed-over plan's card.

import { checkValue, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type RouteShape, thingPage } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { SUBMIT_CARD } from "./card.tsx";
import { PlanReviewEntry, PlanReviewToolsKind, SUBMIT_TOOL } from "./contract.ts";
import { PlanPane } from "./contract.web.ts";
import { PlanReviewIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { PlanReviewPane } from "./pane.tsx";
import { SentReview } from "./sent.tsx";

/** The plan shown; none: the one handed over last. */
const planRoute: RouteShape<DocumentId | undefined> = {
	parse: ([plan, ...rest]) => {
		if (plan === undefined) return { value: undefined, inner: [] };
		if (rest.length > 0 || checkValue(DocumentId, plan) !== undefined) return undefined;
		return { value: plan as DocumentId, inner: [] };
	},
	format: (plan) => (plan === undefined ? [] : [plan]),
};

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: PlanPane,
			title: messages.message("title"),
			icon: PlanReviewIcon,
			component: PlanReviewPane,
			route: planRoute,
			// Drawn again, it would lose the reader's place.
			keepMounted: true,
		}),
	]);
	entryRenderer(self, PlanReviewEntry, SentReview);
	toolCard(self, SUBMIT_TOOL, SUBMIT_CARD);
	thingPage(self, PlanReviewToolsKind, {
		title: messages.message("title"),
		icon: PlanReviewIcon,
		views: [],
		configuration: true,
	});
	self.contribute(Translations, messages.translations);
});
