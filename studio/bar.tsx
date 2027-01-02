// The title bar's end, the same on every page: who needs the person, the apps by their icons, what is no app's (`globals.ts`)
// and the account. Pi's own bar draws the rest. A phone has the apps at its foot (`dock.tsx`), and the Inbox and the person at its head.
import { useCommand, useLinkHref, useLinks, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
	type TitleBarEntry,
	TitleBarTitle,
	type TitleBarViewProps,
	useSharedPhoneBar,
} from "@earendil-works/pi-roam/v1/web/chrome";
import { Fragment, useLayoutEffect, useRef } from "react";
import { moodOf, type SessionRow, useAwake } from "./awake.ts";
import styles from "./bar.module.css";
import { GoHome, NextWaiting } from "./commands.ts";
import { CreatureTile } from "./creature.tsx";
import { Dock } from "./dock.tsx";
import { BeforePage, usePageKey } from "./flight.tsx";
import { useGlobals, usePageName } from "./globals.ts";
import { useLifted } from "./lifted.ts";
import { messages } from "./messages.ts";
import "./page-name.module.css";
import { OwnFace } from "./own-faces.tsx";
import { PersonMenu } from "./person.tsx";
import { useApps } from "./places.ts";
import { StudioHome } from "./plugin.ts";
import { SettingsBack, useSettingsShown } from "./settings-back.tsx";
import { useShownSession } from "./shown.ts";
import { useSwitch } from "./switch.ts";
import { SessionTitle } from "./title.tsx";
import { IN_CODING, useCodings } from "./whereabouts.ts";

export function StudioBar(model: TitleBarViewProps) {
	const { BuiltIn, account } = model;
	const narrow = useNarrowViewport();
	const page = usePageKey();
	const settings = useSettingsShown();
	// A phone bar shared with the host has the host's own switcher and menu.
	if (useSharedPhoneBar()) return <BuiltIn {...model} />;
	// A phone goes round at its foot (`dock.tsx`). Its bar is about what is shown, and at its end the person.
	if (narrow)
		return (
			<>
				<BuiltIn
					{...model}
					account={
						<>
							<BeforePage page={page} />
							<NeedsYou narrow />
							<Items of={model.items.filter(isPageAct)} />
							<PhoneInbox />
							<PersonMenu />
						</>
					}
					home={settings === undefined ? null : <SettingsBack />}
					items={model.items.filter((item) => !isPageAct(item) && !isEveryPage(item))}
				/>
				<PageName />
				<Dock stands={model.items.filter(isEveryPage)} />
			</>
		);
	return (
		<BuiltIn
			{...model}
			account={
				<>
					<BeforePage page={page} />
					<NeedsYou narrow={false} />
					<AppTabs />
					<Items of={model.items.filter(isEveryPage)} />
					{account}
				</>
			}
			// Home is the first of the apps; at the bar's start stands what is worked on.
			home={settings === "alone" ? <SettingsBack /> : <SessionTitle />}
			items={model.items.filter((item) => !isEveryPage(item))}
		/>
	);
}

/** What is begun on a page stands at the bar's end (README, "For other plugins"); what leads away stays at its start. */
const isPageAct = ({ id }: TitleBarEntry) => id?.endsWith(".page-act") === true;

/** What is the same on every page stands in one place on all of them: beside the person, on a phone at the end of its foot, under the thumb. */
const isEveryPage = ({ id }: TitleBarEntry) => id?.endsWith(".every-page") === true;

const Items = ({ of }: { readonly of: readonly TitleBarEntry[] }) =>
	of.map(({ id, node }) => <Fragment key={id}>{node}</Fragment>);

/** Pi's own pages by their name in a phone's bar, as every app's: the page then leaves it out (`page-name.module.css`). */
function PageName() {
	const name = usePageName();
	const of = name?.of;
	useLayoutEffect(() => {
		if (of === undefined) return;
		document.documentElement.dataset.studioPage = of;
		return () => {
			delete document.documentElement.dataset.studioPage;
		};
	}, [of]);
	return name === undefined ? null : <TitleBarTitle title={<span className={styles.page}>{name.title}</span>} />;
}

/** More than this is many. */
const MANY = 99;

/** The Inbox at a phone's head, with how many wait in it: the dock under the thumb keeps an assistant instead. */
function PhoneInbox() {
	const inbox = useGlobals().find((each) => each.id === "inbox");
	const href = useLinkHref();
	if (inbox === undefined) return null;
	const { label, title, waiting, Icon, path, now } = inbox;
	return (
		<a
			aria-current={now ? "page" : undefined}
			aria-label={label}
			className={styles.inbox}
			data-studio-global="inbox"
			href={href(path)}
			title={title}
		>
			<Icon />
			{waiting > 0 ? (
				<span aria-hidden="true" className={styles.count} data-studio-waiting={waiting}>
					{waiting > MANY ? `${MANY}+` : waiting}
				</span>
			) : null}
		</a>
	);
}

function AppTabs() {
	const { t } = useMessages(messages);
	const { apps, toggle } = useSwitch();
	const globals = useGlobals();
	const href = useLinkHref();
	const list = useRef<HTMLElement>(null);
	const card = useRef<HTMLSpanElement>(null);
	const now = apps.find((app) => app.now)?.id ?? globals.find((each) => each.now)?.id;
	useLifted(list, card, `${now} ${apps.length} ${globals.length}`);
	useCommand(GoHome, toggle);
	return (
		<nav aria-label={t("apps")} className={styles.apps} data-studio-apps="" ref={list}>
			<span aria-hidden="true" className={styles.lifted} ref={card} />
			{apps.map(({ id, title, Icon, href, now }) => (
				<a
					aria-current={now ? "page" : undefined}
					aria-label={title}
					className={styles.app}
					data-studio-app={id}
					href={href}
					key={id}
					title={title}
				>
					<Icon />
					<span className={styles.label} data-studio-app-name="">
						{title}
					</span>
				</a>
			))}
			{globals.map(({ id, title, label, waiting, Icon, path, now }) => (
				<a
					aria-current={now ? "page" : undefined}
					aria-label={label}
					className={styles.global}
					data-studio-global={id}
					href={href(path)}
					key={id}
					title={title}
				>
					<Icon />
					{waiting > 0 ? <span aria-hidden="true" className={styles.dot} data-studio-waiting={waiting} /> : null}
					<span className={styles.label} data-studio-app-name="">
						{title}
					</span>
				</a>
			))}
		</nav>
	);
}

/** Who needs the person, but for the session they look at. A press goes to the one that has waited longest. */
function NeedsYou({ narrow }: { readonly narrow: boolean }) {
	const here = useShownSession();
	const awake = useCodings(useAwake());
	return <Waiting narrow={narrow} rows={awake.filter((row) => row.row !== here && moodOf(row) !== "working")} />;
}

type WaitingProps = { readonly narrow: boolean; readonly rows: readonly SessionRow[] };

/** One with a face of its own says it by itself, wherever its plugin has it: the next one's turn. */
function Waiting({ narrow, rows }: WaitingProps) {
	const first = rows.at(-1);
	if (first === undefined) return null;
	return (
		<OwnFace mood="wants" session={first.row} size={0}>
			{(face) =>
				face === undefined ? (
					<WaitingLongest first={first} narrow={narrow} rows={rows} />
				) : (
					<Waiting narrow={narrow} rows={rows.slice(0, -1)} />
				)
			}
		</OwnFace>
	);
}

function WaitingLongest({ narrow, rows, first }: WaitingProps & { readonly first: SessionRow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const atHome = useApps().now === StudioHome;
	const go = () => links.open({ kind: "workspace", workspace: first.row }, IN_CODING);
	useCommand(NextWaiting, go);
	// Home lists them.
	if (atHome) return null;
	const words = t("needCount", rows.length);
	return (
		<button
			aria-label={`${words}: ${first.name}`}
			className={styles.needs}
			data-studio-needs={first.row}
			key={first.row}
			onClick={go}
			title={first.name}
			type="button"
		>
			<CreatureTile id={first.row} mood={moodOf(first)} stand="needs" />
			{narrow ? null : <span>{words}</span>}
		</button>
	);
}
