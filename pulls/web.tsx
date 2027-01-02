// The plugin on the page: a tab beside a session for each pull request, merge request, or issue, and the links that open
// one there.

import { Link } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { PullsPane, RequestLink, type RequestLinkProps } from "./contract.web.ts";
import { PullsIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { PullsView } from "./pane.tsx";
import { labelOf, parseLink, refOf, routeOf, shownOf } from "./target.ts";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: PullsPane,
			title: messages.message("title"),
			icon: PullsIcon,
			component: PullsView,
			route: routeOf,
			tabs: "each",
			tabTitle: (shown) => {
				const ref = shown === undefined ? undefined : refOf(shown);
				return ref === undefined ? undefined : labelOf(ref).split("/").at(-1);
			},
			// Drawn again, it would ask the forge again and lose the reader's place.
			keepMounted: true,
		}),
	]);
	self.contribute(Components, [componentOf(RequestLink, OpensBeside)]);
	self.contribute(Translations, messages.translations);
});

/** Opens in the session's area where there is one; a press for another tab or window goes to the forge as any link. */
function OpensBeside({ url, children }: RequestLinkProps) {
	const side = useSessionSide();
	const ref = parseLink(url);
	return (
		<Link
			data-pulls-link
			href={url}
			onClick={(event) => {
				if (side === undefined || ref === undefined) return;
				if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				side.open(PullsPane, shownOf(ref));
			}}
			rel="noreferrer"
			target="_blank"
		>
			{children}
		</Link>
	);
}
