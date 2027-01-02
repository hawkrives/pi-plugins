// The way out of any Settings page, a thing's, a place's or Pi's own: back to where the person was before. Pi's own link there only
// leads up, to the Settings of the place around it, and so at last to Pi's own, from where nothing led back.
import {
	ChevronLeftIcon,
	useLinkHref,
	useMessages,
	useNarrowViewport,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { SETTINGS } from "./addresses.ts";
import { useGlobalPlace } from "./globals.ts";
import { messages } from "./messages.ts";
import { useApps } from "./places.ts";
import { StudioHome } from "./plugin.ts";
import styles from "./title.module.css";

/** Which Settings the page shows: a place's or thing's, drawn in Coding beside the sidebar, or a page of their own. */
export function useSettingsShown(): "coding" | "alone" | undefined {
	const page = usePageView();
	const place = useGlobalPlace();
	if (page.kind === "app" && page.piece[0] === SETTINGS) return "coding";
	return place === "settings" ? "alone" : undefined;
}

export function SettingsBack() {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const href = useLinkHref();
	const { last, at } = useApps();
	return (
		<a aria-label={t("back")} className={styles.back} data-studio-back="" href={href(at(last ?? StudioHome))}>
			<ChevronLeftIcon />
			{narrow ? null : t("back")}
		</a>
	);
}
