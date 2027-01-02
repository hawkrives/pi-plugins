// A session on a phone. Its name is the bar's title, and a press on it has what can be done with the session (`acts.tsx`)
// and lists what is in it: the views open, once there are two, and what can be opened. Tabs show only once there is more than the conversation to go between.
import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { Pi, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import {
	ActionRow,
	AddIcon,
	ChatBubbleIcon,
	CheckIcon,
	ChoiceRow,
	CloseIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	type Target,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CodingScreenTitleProps, SessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { ActsRow, NameActs, type NamedActs, ThingRows } from "./acts.tsx";
import { useMood } from "./awake.ts";
import { CreatureTile } from "./creature.tsx";
import { useShownSession } from "./shown.ts";
import styles from "./strip.module.css";
import { useCodingSession } from "./title.tsx";
import { IN_CODING } from "./whereabouts.ts";

/**
 * A session names itself, always: in the title bar (`title.tsx`), on a phone too (`StudioStrip`). A thing is named as
 * Pi names it, but the place before it is a link there, as a path's parent is; anything else is Pi's to name.
 */
export function StudioScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	if (shows.kind === "session") return null;
	return <FocusTitle BuiltIn={BuiltIn} target={shows.target} />;
}

function FocusTitle({ target, BuiltIn }: { readonly target: Target } & Pick<CodingScreenTitleProps, "BuiltIn">) {
	const names = useNames();
	const iconOf = useKindIcon();
	const links = useLinks();
	const located = useLocate(target);
	const shows = { kind: "focus", target } as const;
	if (located.kind !== "ready" || !["here", "above", "hidden"].includes(located.placement))
		return <BuiltIn shows={shows} />;
	if (!("row" in located) || !("kind" in located.row)) return <BuiltIn shows={shows} />;
	const at = located.path.at(-1);
	// Pi's root says nothing, as every path starts there (Pi's own title leaves it out too).
	if (at === undefined || at.kind === Pi.name) return <BuiltIn shows={shows} />;
	const Icon = iconOf(located.row.kind);
	const place = names.place(at.kind, at.name);
	return (
		<TitleBarTitle
			icon={Icon === undefined ? undefined : <Icon />}
			subtitle={
				at.present ? (
					<a
						className={styles.place}
						data-studio-place={at.workspace}
						href={links.href({ kind: "workspace", workspace: at.workspace }, IN_CODING)}
					>
						{place}
					</a>
				) : (
					place
				)
			}
			title={<span data-coding-title={target.kind}>{names.thing(located.row.kind, located.row.name)}</span>}
		/>
	);
}

const INFO = ["info"] as const;

export function StudioStrip({ tabs }: { readonly tabs: SessionTabs }) {
	const session = useCodingSession();
	const shown = useShownSession();
	const held = useWorkspace(shown, INFO);
	const mood = useMood(session);
	const [open, setOpen] = useState(false);
	const name = held.kind === "ready" ? held.held.data.info.name : "";
	return (
		<>
			{session !== undefined ? (
				<TitleBarTitle
					icon={<CreatureTile id={session} mood={mood} stand="title" />}
					title={
						<button
							aria-expanded={open}
							className={styles.name}
							data-studio-title=""
							onClick={() => setOpen(true)}
							type="button"
						>
							<span data-studio-name="">{name}</span>
							<KeyboardArrowDownIcon />
						</button>
					}
				/>
			) : null}
			{tabs.views.length > 1 ? (
				// In another app's page the bar is that app's, and so is the name in it: what is open beside the chat has a +.
				<Views onAdd={session === undefined ? () => setOpen(true) : undefined} tabs={tabs} />
			) : null}
			{open ? (
				<NameActs name={name} onClose={() => setOpen(false)} session={shown}>
					{(acts) => <Inside acts={acts} name={name} session={shown} tabs={tabs} />}
				</NameActs>
			) : null}
		</>
	);
}

const THING = "thing:";

/** Fewer than these are closed by their own ×: with more, all but one can be closed at once. */
const MANY = 3;

const inSight = (tab: Element | null | undefined) => tab?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** The tabs in one row that scrolls: as Pi's, for whoever listens to the page and for the keys. */
function Views({ tabs, onAdd }: { readonly tabs: SessionTabs; readonly onAdd: (() => void) | undefined }) {
	const { t } = useMessages(piMessages);
	const row = useRef<HTMLDivElement>(null);
	useNewestInSight(row, tabs);
	return (
		<div className={styles.views} data-coding-strip="">
			<Tabs.List aria-label={t("views")} className={styles.list} ref={row}>
				{tabs.views.map((view) => (
					<span
						className={styles.view}
						data-active={view.shown ? "" : undefined}
						data-coding-chip={view.pane}
						data-coding-pending={view.pending ? "" : undefined}
						key={view.pane}
					>
						<Tabs.Tab
							className={styles.press}
							onClick={({ currentTarget }) =>
								view.shown ? inSight(currentTarget.parentElement) : tabs.show(view.pane)
							}
							onDoubleClick={() => tabs.keep(view.pane)}
							value={view.pane}
						>
							<span className={styles.title}>{view.title}</span>
							{view.unseen ? <span aria-label={t("unseen")} className={styles.unseen} role="img" /> : null}
						</Tabs.Tab>
						{view.shown && view.closable ? (
							<IconButton
								aria-label={t("closeView", view.title)}
								className={styles.close}
								data-coding-chip-close={view.pane}
								// The second tap of a double one, which keeps the tab, may meet the × that came under it.
								onClick={({ detail }) => (detail > 1 ? tabs.keep(view.pane) : tabs.close([view.pane]))}
							>
								<CloseIcon />
							</IconButton>
						) : null}
					</span>
				))}
			</Tabs.List>
			{onAdd === undefined ? null : (
				<IconButton
					aria-haspopup="dialog"
					aria-label={t("addView")}
					className={styles.end}
					data-coding-add=""
					onClick={onAdd}
				>
					<AddIcon />
				</IconButton>
			)}
			{tabs.views.length < MANY ? null : (
				<span className={styles.end}>
					<PaneTabMenu onClose={tabs.close} onShow={tabs.show} shown={tabs.shown} tabs={tabs.views} />
				</span>
			)}
		</div>
	);
}

/** Brings the tab shown in sight, and one that came with something new, also as titles come; a person's own scrolling stays. */
function useNewestInSight(row: RefObject<HTMLElement | null>, { views, shown }: SessionTabs): void {
	const seen = useRef<readonly string[]>(undefined);
	const all = views.map(({ pane }) => pane).join("\n");
	const unseen = views.flatMap((view) => (view.unseen ? [view.pane] : []));
	const fresh = unseen.findLast((pane) => seen.current?.includes(pane) === false);
	useLayoutEffect(() => {
		seen.current = unseen;
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: which tabs there are moves it, not what they say of themselves.
	useLayoutEffect(() => {
		const list = row.current;
		const target = list?.querySelector(`[data-coding-chip="${CSS.escape(fresh ?? shown)}"]`);
		if (!list || !target) return;
		const resized = new ResizeObserver(() => inSight(target));
		for (const tab of list.children) resized.observe(tab);
		return () => resized.disconnect();
	}, [all, shown, unseen.join("\n")]);
}

/** What can be done with the session, and what is in it: a press goes there, once the sheet has gone. */
function Inside({
	acts,
	name,
	session,
	tabs,
}: {
	readonly acts: NamedActs;
	readonly name: string;
	readonly session: WorkspaceId | undefined;
	readonly tabs: SessionTabs;
}) {
	const { t } = useMessages(piMessages);
	const iconOf = useKindIcon();
	const mood = useMood(session);
	const things = tabs.things.kind === "ready" ? tabs.things.rows : [];
	// What can be done with the thing shown, as on its tab on a desktop: Pi names a thing's pane by it.
	const view = tabs.views.find((each) => each.shown && each.pane.startsWith(THING));
	const shownThing =
		view === undefined
			? undefined
			: { title: view.title, pane: view.pane, thing: view.pane.slice(THING.length) as ThingId };
	return (
		<RowSheet
			Icon={() => (session === undefined ? null : <CreatureTile id={session} mood={mood} />)}
			line={null}
			onClose={acts.ended}
			onRename={acts.rename}
			title={name}
		>
			{({ close, rename }) => {
				const go = (act: () => void) => () => {
					acts.then(act);
					close();
				};
				return (
					<>
						<ActsRow acts={acts} close={close} rename={rename} />
						{tabs.views.length < 2 ? null : (
							<RowList>
								{tabs.views.map((view) => (
									<ChoiceRow
										current={view.shown}
										end={view.shown ? <CheckIcon /> : undefined}
										Icon={view.icon ?? ChatBubbleIcon}
										key={view.pane}
										name={view.title}
										onChoose={go(() => tabs.show(view.pane))}
									/>
								))}
							</RowList>
						)}
						{shownThing === undefined || session === undefined ? null : (
							<>
								<RowHeading>{shownThing.title}</RowHeading>
								<ThingRows
									acts={acts}
									close={close}
									onGone={() => tabs.close([shownThing.pane])}
									session={session}
									thing={shownThing.thing}
								/>
							</>
						)}
						<RowHeading>{t("open")}</RowHeading>
						<RowList>
							{things.map((thing) => (
								<ChoiceRow
									Icon={iconOf(thing.kind)}
									key={thing.thing}
									name={thing.name}
									onChoose={go(() => tabs.open({ kind: "thing", thing: thing.thing }))}
								/>
							))}
							{tabs.entries.map((entry) => (
								<ChoiceRow
									Icon={entry.icon}
									key={entry.part}
									name={entry.title}
									onChoose={go(() => tabs.open({ kind: "part", part: entry.part }))}
								/>
							))}
							{tabs.make === undefined ? null : (
								<ActionRow Icon={AddIcon} label={t("newAny")} onChoose={go(tabs.make)} plain />
							)}
						</RowList>
						{tabs.things.kind === "loading" ? <RowNote>{t("loading")}</RowNote> : null}
						{tabs.things.kind === "failed" ? (
							<ErrorLine text={`${t("thingsFailed")} ${tabs.things.error}`} />
						) : null}
					</>
				);
			}}
		</RowSheet>
	);
}
