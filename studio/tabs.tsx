// The tabs over a pane, in every layout of panes: each says what it is, "Chat", "Files", a file's name. A session shown
// by its conversation alone has none; its + stands beside its name (`title.tsx`).
import { IconButton, Tabs } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	ChatBubbleIcon,
	CloseIcon,
	ContextMenu,
	createPortal,
	useMessages,
	usePageView,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import {
	messages as layoutMessages,
	PaneTab,
	type PaneTabBarProps,
	PaneTabMenu,
	type PaneTabProps,
} from "@earendil-works/pi-roam/v1/web/layout";
import { Fragment, useRef, useState } from "react";
import { Asked, type Dialog, Items, NameField, useAway, useRail, useThingMenu } from "./acts.tsx";
import { useShownSession } from "./shown.ts";
import styles from "./tabs.module.css";
import { useBesideTitle } from "./title.tsx";

export function StudioTabBar({ band, tabs, focused, insertBefore, end, actions }: PaneTabBarProps) {
	const { t } = useMessages(layoutMessages);
	const session = useSessionTabs();
	const beside = useBesideTitle();
	const row = useRef<HTMLDivElement>(null);
	const active = tabs.find((tab) => tab.active);
	const page = usePageView();
	// In another app's page the name is that app's, and what else can be opened is in Coding.
	const elsewhere = page.kind === "app" && page.app.id !== CodingApp;
	// The layout finds a band by its element: it stays, taking no room.
	if (session?.views.length === 1 && (elsewhere || (beside !== null && band["data-top-band"] !== undefined)))
		return (
			<>
				<div {...band} hidden />
				{beside === null ? null : createPortal(end, beside)}
			</>
		);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div {...band} className={styles.band} data-focused={focused ? "" : undefined}>
			<Tabs.Root className={styles.tabs} value={active?.pane ?? null}>
				<div className={styles.row} ref={row}>
					<Tabs.List aria-label={t("tabs")} className={styles.list}>
						{tabs.map((tab, index) => (
							<Fragment key={tab.pane}>
								{insertBefore === tab.pane ? insert : null}
								<PaneTab actions={actions} index={index} tab={tab} tabs={tabs} />
							</Fragment>
						))}
						{insertBefore === null ? insert : null}
					</Tabs.List>
				</div>
			</Tabs.Root>
			{end === undefined || end === null ? null : (
				<span className={styles.end} data-pane-group-end="">
					{end}
				</span>
			)}
			{active === undefined ? null : (
				<span className={styles.menu}>
					<PaneTabMenu
						onClose={actions.close}
						onShow={(pane) => {
							row.current
								?.querySelector(`[data-pane-tab="${CSS.escape(pane)}"]`)
								?.scrollIntoView({ block: "nearest", inline: "nearest" });
							actions.show(pane);
						}}
						shown={active.pane}
						tabs={tabs}
					/>
				</span>
			)}
		</div>
	);
}

const MIDDLE = 1;

export function StudioTab({ tab, index, tabs, actions }: PaneTabProps) {
	const { t } = useMessages(layoutMessages);
	const popup = usePopup();
	const { pane } = tab;
	const chat = useSessionTabs()?.views.find((view) => view.pane === pane)?.kind === "transcript";
	const Icon = tab.icon ?? (chat ? ChatBubbleIcon : undefined);
	// A thing's tab has the menu its row in the sidebar has: Pi names a thing's pane by it (`thing:<id>`).
	const thing = pane.startsWith(THING) ? (pane.slice(THING.length) as ThingId) : undefined;
	const session = useShownSession();
	const model = useRail();
	const [dialog, setDialog] = useState<Dialog>();
	const away = useAway(session);
	const closable = (some: PaneTabProps["tabs"]) => some.filter((each) => each.closable).map((each) => each.pane);
	const items = [
		{ label: "closeTab", panes: closable([tab]) },
		{ label: "closeOthers", panes: closable(tabs.filter((each) => each.pane !== pane)) },
		{ label: "closeRight", panes: closable(tabs.slice(index + 1)) },
		{ label: "closeAll", panes: closable(tabs) },
	] as const;
	return (
		<ContextMenu.Root popup={popup}>
			<ContextMenu.Trigger
				render={
					<span
						{...tab.mark}
						className={styles.tab}
						data-active={tab.active ? "" : undefined}
						data-pane-pending={tab.pending ? "" : undefined}
						data-studio-tab=""
					/>
				}
			>
				<Tabs.Tab
					className={styles.press}
					onAuxClick={(event) => {
						if (event.button === MIDDLE && tab.closable) actions.close([pane]);
					}}
					onClick={() => actions.show(pane)}
					onDoubleClick={() => {
						if (tab.pending) actions.keep(pane);
					}}
					onPointerDown={(event) => actions.drag(pane, event)}
					value={pane}
				>
					{Icon === undefined ? null : (
						<span aria-hidden="true" className={styles.icon}>
							<Icon />
						</span>
					)}
					{dialog?.kind === "rename" ? (
						<NameField
							name={dialog.name}
							onEnd={(name) => {
								setDialog(undefined);
								if (name !== undefined) away((context) => dialog.rename(name, context));
							}}
						/>
					) : (
						<span className={styles.title} data-pane-title="">
							{tab.title}
						</span>
					)}
				</Tabs.Tab>
				{tab.unseen ? <span aria-label={t("unseen")} className={styles.unseen} role="img" /> : null}
				{tab.closable ? (
					<IconButton
						aria-label={t("close", tab.title)}
						className={styles.close}
						data-pane-close={pane}
						onClick={() => actions.close([pane])}
					>
						<CloseIcon />
					</IconButton>
				) : null}
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup data-pane-menu={pane}>
						{thing === undefined || session === undefined || model === undefined ? null : (
							<>
								<ThingItems
									away={away}
									close={() => popup.onOpenChange(false)}
									model={model}
									onDialog={setDialog}
									session={session}
									thing={thing}
								/>
								<ContextMenu.Separator />
							</>
						)}
						{items.map(({ label, panes }) => (
							<ContextMenu.Item disabled={panes.length === 0} key={label} onClick={() => actions.close(panes)}>
								{t(label)}
							</ContextMenu.Item>
						))}
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
			{thing === undefined || session === undefined || model === undefined ? null : (
				<MenuKept model={model} session={session} thing={thing} />
			)}
			{dialog === undefined || dialog.kind === "rename" ? null : (
				<Asked
					// What is deleted leaves its tab too, instead of "Not available" in it.
					away={(run) =>
						away(async (context) => {
							await run(context);
							actions.close([pane]);
						})
					}
					dialog={dialog}
					onClose={() => setDialog(undefined)}
				/>
			)}
		</ContextMenu.Root>
	);
}

const THING = "thing:";

function ThingItems({
	model,
	session,
	thing,
	...rest
}: {
	readonly model: RailModel;
	readonly session: WorkspaceId;
	readonly thing: ThingId;
	readonly away: ReturnType<typeof useAway>;
	readonly close: () => void;
	readonly onDialog: (dialog: Dialog) => void;
}) {
	return <Items {...rest} menu={useThingMenu(model, session, thing)} />;
}

/** Holds what the menu reads while the tab is there, so that it opens whole. */
function MenuKept({
	model,
	session,
	thing,
}: {
	readonly model: RailModel;
	readonly session: WorkspaceId;
	readonly thing: ThingId;
}) {
	useThingMenu(model, session, thing);
	return null;
}
