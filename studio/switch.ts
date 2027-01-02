// The apps to go to, for the title bar and a phone's dock.
import { Apps, homePath, navigate, useLinkHref, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { PI_HOME } from "./addresses.ts";
import { useApps } from "./places.ts";
import { StudioHome } from "./plugin.ts";
import { THIN } from "./thin-icons.tsx";

/** The apps in the order they are offered, Home first, each with where it was left. */
export function useSwitch() {
	const text = useMessageText();
	const href = useLinkHref();
	const registered = useRegistry(Apps);
	const { now, before, at } = useApps();
	const apps = useMemo(() => {
		const listed = [...(registered?.byId.values() ?? [])].flatMap(({ value }) =>
			(value.listed && value.id !== PI_HOME) || value.id === StudioHome ? [value] : [],
		);
		return listed.sort((a, b) => Number(b.id === StudioHome) - Number(a.id === StudioHome));
	}, [registered]);
	return {
		apps: apps.map(({ id, title, icon }) => ({
			id,
			title: text(title),
			Icon: THIN[id] ?? icon,
			now: id === now,
			href: href(id === StudioHome ? homePath([], StudioHome) : at(id)),
		})),
		/** Home from anywhere, and from Home back to the app left for it. */
		toggle: () => {
			if (now === StudioHome) {
				if (before !== undefined) navigate(at(before));
				return;
			}
			navigate(homePath([], StudioHome));
		},
	};
}
