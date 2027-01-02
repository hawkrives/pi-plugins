// The session the page shows, whichever app draws it.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { usePageView } from "@earendil-works/pi-roam/v1/web";

export function useShownSession(): WorkspaceId | undefined {
	const page = usePageView();
	if (page.kind !== "app" && page.kind !== "target") return undefined;
	const last = page.path.at(-1);
	return last?.kind === SessionWorkspace.name ? last.workspace : undefined;
}
