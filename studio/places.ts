// Where each app was left, so going back to it goes back there: the switcher's links, on this device.
import { map, str } from "@earendil-works/pi-roam/v1";
import { homePath, plugin, usePageSlot, usePageView } from "@earendil-works/pi-roam/v1/web";
import { useDrawnPage, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";
import { INBOX, isSettingsPath, SETTINGS } from "./addresses.ts";

const web = plugin("tung.studio");

const LeftAt = web.pageSlot<Readonly<Record<string, string>>>("left-at", {
	initial: {},
	stored: { version: 2, schema: map(str()) },
});

/** The app the page shows, the one before it, and each app's last address. */
export function useApps(): {
	readonly now: string | undefined;
	readonly before: string | undefined;
	/** The app last shown, also while a page that is no app's is. */
	readonly last: string | undefined;
	readonly at: (app: string) => string;
} {
	const next = usePageView();
	const page = useDrawnPage(next);
	const [left, setLeft] = usePageSlot(LeftAt);
	// The Inbox is drawn in Coding and no part of it: Coding is still where it was left.
	const inbox = page.kind === "app" && page.piece[0] === INBOX;
	const now = page.kind === "app" && !inbox ? page.app.id : undefined;
	// Settings are looked into, not a place to be: kept as the last one, an app's button would lead there for good.
	const settings = page.kind === "app" && page.piece[0] === SETTINGS;
	// An address by a target's ids alone is still on its way to its full one.
	const onItsWay = useRoute().kind === "at";
	const arrived = !settings && !onItsWay && page === next && now !== undefined;
	const address = addressOf(window.location);
	useEffect(() => {
		if (!arrived || now === undefined) return;
		setLeft((kept) => {
			const before = kept[NOW] === now ? kept[BEFORE] : kept[NOW];
			if (kept[now] === address && kept[NOW] === now) return kept;
			return { ...kept, [now]: address, [NOW]: now, ...(before === undefined ? {} : { [BEFORE]: before }) };
		});
	}, [arrived, now, address, setLeft]);
	return {
		now,
		before: left[NOW] === now ? left[BEFORE] : left[NOW],
		last: now ?? left[NOW],
		// One kept before this was so is no place either.
		at: (app) =>
			(isSettingsPath(left[app] ?? "") ? undefined : left[app]) ??
			homePath([], app as Parameters<typeof homePath>[1]),
	};
}

/** Beside the apps' ids, which hold a dot. */
const NOW = "now";
const BEFORE = "before";

/** The page's address without what lies over it (an open sheet's route). */
function addressOf({ pathname, search }: Location): string {
	const asked = new URLSearchParams(search);
	asked.delete("modal");
	const rest = asked.toString();
	return rest === "" ? pathname : `${pathname}?${rest}`;
}
