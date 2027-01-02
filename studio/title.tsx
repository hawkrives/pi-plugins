// The session's name, in the title bar and nowhere else: it stands at the start of what is worked in and stays there
// however the views below it are opened, split and dragged. With the conversation alone there is nothing to go between,
// so there are no tabs, and what opens another view stands beside the name.
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { usePageView, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useTitleRowRegion } from "@earendil-works/pi-roam/v1/web/chrome";
import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { NameMenu } from "./acts.tsx";
import { useMood } from "./awake.ts";
import { CreatureTile } from "./creature.tsx";
import { BeforePage, usePageKey } from "./flight.tsx";
import { SettingsBack, useSettingsShown } from "./settings-back.tsx";
import { useShownSession } from "./shown.ts";
import styles from "./title.module.css";

let beside: HTMLElement | null = null;
const watchers = new Set<() => void>();

function setBeside(element: HTMLElement | null): void {
	beside = element;
	for (const tell of watchers) tell();
}

/** Where a control stands beside the name; `null` while no name shows. */
export function useBesideTitle(): HTMLElement | null {
	return useSyncExternalStore(
		(tell) => {
			watchers.add(tell);
			return () => watchers.delete(tell);
		},
		() => beside,
	);
}

/** The session Coding shows, if it shows one. */
export function useCodingSession() {
	const page = usePageView();
	const session = useShownSession();
	return page.kind === "app" && page.app.id === CodingApp ? session : undefined;
}

const INFO = ["info"] as const;

export function SessionTitle() {
	const session = useCodingSession();
	const page = usePageKey();
	const inSettings = useSettingsShown() === "coding";
	const held = useWorkspace(session, INFO);
	const mood = useMood(session);
	// It takes the row to the bar's end, so that the views' tabs stay in a row of their own below it.
	const [region, setRegion] = useState<HTMLElement | null>(null);
	useTitleRowRegion(region);
	useStartOfMain(region);
	const name = held.kind === "ready" ? held.held.data.info.name : "";
	return (
		<>
			<BeforePage page={page} />
			{inSettings ? (
				<div className={styles.region} ref={setRegion}>
					<SettingsBack />
				</div>
			) : session === undefined ? null : (
				<div className={styles.region} data-studio-title="" ref={setRegion}>
					<h1 className={styles.title} title={name}>
						<CreatureTile id={session} mood={mood} stand="title" />
						<NameMenu session={session}>
							<span className={styles.name} data-studio-name="">
								{name}
							</span>
						</NameMenu>
					</h1>
					<span className={styles.beside} ref={setBeside} />
				</div>
			)}
		</>
	);
}

/** The room Pi keeps around what is taken in the row: with it off the sidebar, the sidebar still starts at the top. */
const KEPT = 17;

/** Keeps `element` at the start of the main area, as the sidebar beside it is resized, hidden and shown. */
function useStartOfMain(element: HTMLElement | null): void {
	useLayoutEffect(() => {
		const bar = element?.parentElement;
		const page = document.querySelector("[data-frame] > main");
		if (!element || !bar || page === null) return;
		let main: Element | null = null;
		const place = () => {
			// Over nothing yet, it is not seen: the browser's Back shows it before the page it stands over.
			element.style.visibility = main === null ? "hidden" : "";
			if (main === null) return;
			const from = bar.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(bar).paddingLeft);
			element.style.marginInlineStart = `${Math.max(0, main.getBoundingClientRect().left - from + KEPT)}px`;
		};
		const resized = new ResizeObserver(place);
		// The sidebar says it is hidden, shown or dragged by its attributes: taken before the next frame is laid out, as
		// Pi measures the row in that one, and a title still in its old place would move all that is in it for a frame.
		const told = new MutationObserver(place);
		const find = () => {
			const next = page.querySelector("[data-coding-app] > main");
			if (next === main && next !== null) return;
			main = next;
			came.disconnect();
			// Found, only the page itself going can change it: what is said in it is none of this.
			came.observe(page, { childList: true, subtree: main === null });
			resized.disconnect();
			told.disconnect();
			place();
			if (main === null) return;
			resized.observe(main);
			resized.observe(bar);
			const sidebar = page.querySelector("[data-coding-sidebar]");
			if (sidebar !== null)
				told.observe(sidebar, { attributes: true, attributeFilter: ["data-collapsed", "style"] });
		};
		const came = new MutationObserver(find);
		came.observe(page, { childList: true, subtree: true });
		find();
		return () => {
			came.disconnect();
			resized.disconnect();
			told.disconnect();
		};
	}, [element]);
}
