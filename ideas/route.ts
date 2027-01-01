// The page's own part of the address: the list, a new chat, or one under way.

import { checkValue, SessionId } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export type At =
	| { readonly kind: "list" }
	| { readonly kind: "new" }
	| { readonly kind: "chat"; readonly session: SessionId };
export const LIST: At = { kind: "list" };

export const ideasRoute: RouteShape<At> = {
	parse: ([kind, session, ...inner]) => {
		if (kind === undefined) return { value: LIST, inner: [] };
		if (kind === "new" && session === undefined) return { value: { kind }, inner: [] };
		if (kind !== "chat" || session === undefined || checkValue(SessionId, session) !== undefined) return undefined;
		return { value: { kind, session: session as SessionId }, inner };
	},
	format: (at) => (at.kind === "list" ? [] : at.kind === "new" ? ["new"] : ["chat", at.session]),
};
