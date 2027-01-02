// The sidebar's foot: what is about the list itself, how much of a place it shows and whether it is there at all.
// Settings and the Inbox are no part of it (`globals.ts`), but where a host's own bar has no room for them. With the sidebar hidden, the slim column left of it keeps its sessions as their creatures, so going from one to
// another never needs the sidebar back.
import { IconButton, Sidebar, Tooltip } from "@earendil-works/elanor-react";
import { messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import { DockToRightIcon, InboxIcon, SettingsIcon, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSharedPhoneBar } from "@earendil-works/pi-roam/v1/web/chrome";
import type { RailFootModel } from "@earendil-works/pi-roam/v1/web/coding";
import { moodOf } from "./awake.ts";
import { CreatureTile } from "./creature.tsx";
import styles from "./foot.module.css";
import { useListedSessions } from "./listed.ts";
import { messages } from "./messages.ts";
import { useShownSession } from "./shown.ts";
import { IN_CODING } from "./whereabouts.ts";

export function StudioFoot({ model }: { readonly model: RailFootModel }) {
	const { t } = useMessages(messages);
	const { t: pi } = useMessages(piMessages);
	const { frame, things } = model;
	const hosts = useSharedPhoneBar();
	const settings = hosts ? model.settings : undefined;
	const inbox = hosts ? model.inbox : undefined;
	const collapsed = frame.kind === "sidebar" && frame.collapsed;
	return (
		<div className={styles.foot} data-coding-rail-foot="" data-collapsed={collapsed ? "" : undefined}>
			{collapsed ? <Sessions /> : null}
			{collapsed ? null : (
				<button
					className={styles.settings}
					data-coding-things-switch={things.shown}
					onClick={() => things.show(LAYERS[things.shown].next)}
					title={t(LAYERS[things.shown].does)}
					type="button"
				>
					<Layers lit={LAYERS[things.shown].lit} />
					<span>{t(LAYERS[things.shown].shown)}</span>
				</button>
			)}
			{settings === undefined ? null : (
				<button
					aria-label={pi("settings")}
					aria-pressed={settings.pressed}
					className={styles.settings}
					data-coding-pi-settings={settings.pressed ? "on" : "off"}
					onClick={settings.toggle}
					title={collapsed ? pi("settings") : undefined}
					type="button"
				>
					<SettingsIcon />
					{collapsed ? null : <span>{pi("settings")}</span>}
				</button>
			)}
			{inbox === undefined ? null : (
				<IconButton
					aria-label={inbox.label}
					aria-pressed={inbox.pressed}
					className={styles.icon}
					data-coding-inbox-entry=""
					hierarchy="tertiary"
					onClick={inbox.toggle}
					title={inbox.tip}
				>
					<span className={styles.inbox}>
						<InboxIcon />
						{inbox.waiting ? <span aria-hidden="true" className={styles.dot} data-coding-inbox-badge="" /> : null}
					</span>
				</IconButton>
			)}
			{frame.kind === "sidebar" ? (
				<Sidebar.Trigger
					aria-expanded={!collapsed}
					aria-label={pi(collapsed ? "expandRail" : "collapseRail")}
					// biome-ignore lint/a11y/useValidAriaValues: Elanor's default toggle state is left out; `aria-expanded` says it.
					aria-pressed={undefined}
					className={styles.icon}
					data-coding-rail-collapse=""
					title={pi(collapsed ? "expandRail" : "collapseRail")}
				>
					<DockToRightIcon aria-hidden="true" />
				</Sidebar.Trigger>
			) : null}
		</div>
	);
}

/** How much of a place the list shows, a layer more at each press, and round again. */
const LAYERS = {
	none: { lit: 1, next: "content", shown: "shownNone", does: "thingsNone" },
	content: { lit: 2, next: "all", shown: "shownContent", does: "thingsContent" },
	all: { lit: 3, next: "none", shown: "shownAll", does: "thingsAll" },
} as const;

/** Three sheets, those shown lit from the top. */
function Layers({ lit }: { readonly lit: 1 | 2 | 3 }) {
	return (
		<svg aria-hidden="true" className={styles.layers} data-lit={lit} viewBox="0 0 16 16">
			<path d="M8 1.5 14.5 5 8 8.5 1.5 5z" />
			<path d="M1.5 8 8 11.5 14.5 8" />
			<path d="M1.5 11 8 14.5 14.5 11" />
		</svg>
	);
}

/**
 * The sidebar's sessions without their names: the same ones, in the same order. The name is a hover away.
 */
function Sessions() {
	const { t } = useMessages(piMessages);
	const links = useLinks();
	const here = useShownSession();
	const listed = useListedSessions();
	return (
		<nav aria-label={t("rail")} className={styles.sessions} data-studio-slim="">
			{listed.map((row) => (
				<Tooltip.Root key={row.workspace}>
					<Tooltip.Trigger
						render={
							<a
								aria-current={row.workspace === here ? "page" : undefined}
								aria-label={row.name}
								className={styles.session}
								data-studio-slim-session={row.workspace}
								href={links.href({ kind: "workspace", workspace: row.workspace }, IN_CODING)}
							>
								<CreatureTile
									id={row.workspace}
									mood={row.presence.kind === "present" ? moodOf(row.presence) : "asleep"}
								/>
							</a>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner side="inline-end">
							<Tooltip.Popup>{row.name}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			))}
		</nav>
	);
}
