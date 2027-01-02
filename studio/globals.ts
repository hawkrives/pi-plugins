// What is Pi's own and no app's: the requests its agents wait on, and its settings. Both are places of their own, one
// press from every page. Pi has its Settings outside any app; its Inbox it draws in Coding alone, whose sidebar is no
// part of it, so it is shown without (`places.module.css`).
import { type Context, formatNumber, PI_WORKSPACE, RequestInbox } from "@earendil-works/pi-roam/v1";
import { CodingApp, messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import {
	InboxIcon,
	redirect,
	SettingsIcon,
	useAction,
	useHeld,
	useMe,
	useMessages,
	usePageView,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, useEffect, useLayoutEffect, useState } from "react";
import { INBOX, inboxPath, PLUGINS, SETTINGS, settingsPath } from "./addresses.ts";
import { messages } from "./messages.ts";
import { Shared } from "./shared.ts";

export type GlobalPlace = "inbox" | "settings";

const INFO = ["info"] as const;

/** Which of them the page shows. */
export function useGlobalPlace(): GlobalPlace | undefined {
	const page = usePageView();
	const route = useRoute();
	if (page.kind === "app" && page.app.id === CodingApp && page.piece[0] === INBOX) return "inbox";
	return route.kind === "target" && route.face.kind === "settings" ? "settings" : undefined;
}

/** Pi's own page that is shown, if it is one with a name of its own and not a part of another: the Inbox, the plugins, Pi's Settings. */
export function usePageName(): { readonly of: GlobalPlace | "plugins"; readonly title: string } | undefined {
	const place = useGlobalPlace();
	const route = useRoute();
	const page = usePageView();
	const { t } = useMessages(piMessages);
	const own = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const whose = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	if (place === "inbox") return { of: place, title: t("inbox") };
	if (page.kind === "app" && page.app.id === PLUGINS && page.piece.length === 0)
		return { of: "plugins", title: own.t("plugins") };
	const mine = route.kind === "target" && route.target.kind === "workspace" && route.target.workspace === whose;
	return place === "settings" && mine ? { of: place, title: t("settings") } : undefined;
}

export type Global = {
	readonly id: GlobalPlace;
	readonly title: string;
	/** Its title, and how many wait there. */
	readonly label: string;
	readonly waiting: number;
	readonly Icon: ComponentType;
	readonly path: string;
	readonly now: boolean;
};

/** Those the reader has: a person's Inbox, and Pi's Settings for whoever is present there. */
export function useGlobals(): readonly Global[] {
	const { t } = useMessages(piMessages);
	const now = useGlobalPlace();
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const person = useMe()?.kind === "person";
	const waiting = useWaiting(person);
	const inbox: Global = {
		id: "inbox",
		title: t("inbox"),
		label: waiting === 0 ? t("inbox") : t("inboxCount", formatNumber(waiting), waiting === 1),
		waiting,
		Icon: InboxIcon,
		path: inboxPath(),
		now: now === "inbox",
	};
	return [
		...(person ? [inbox] : []),
		...(info?.present === true
			? [
					{
						id: "settings",
						title: t("settings"),
						label: t("settings"),
						waiting: 0,
						Icon: SettingsIcon,
						path: settingsPath(info.workspace),
						now: now === "settings",
					} as const,
				]
			: []),
	];
}

const REVISION = ["revision"] as const;

/** What `ask` reads of the person's Inbox, again whenever something comes to it or goes; `none` until it has answered. */
function useInbox<T>(person: boolean, ask: (inbox: Inbox, ctx: Context) => Promise<T>, none: T): T {
	const hold = useHeld(RequestInbox, person ? {} : undefined, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [answer, setAnswer] = useState(none);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `revision` says that there may be others now.
	useEffect(() => {
		if (held === undefined) return;
		let asked = true;
		void overlap((ctx) => ask(held.plain, ctx)).then((reply) => {
			if (asked && reply.kind === "done") setAnswer(() => reply.value);
		});
		return () => {
			asked = false;
		};
	}, [held, revision, overlap, ask]);
	return person ? answer : none;
}

type Inbox = Extract<ReturnType<typeof useHeld<typeof RequestInbox>>, { readonly kind: "ready" }>["held"]["plain"];

const howMany = (inbox: Inbox, ctx: Context) => inbox.count({}, ctx);

/** How many requests wait on the person. */
const useWaiting = (person: boolean) => useInbox(person, howMany, 0);

/** As many as a person looks through. */
const FIRST = 50;
const NOBODY: ReadonlyMap<string, string> = new Map();

const whose = async (inbox: Inbox, ctx: Context): Promise<ReadonlyMap<string, string>> => {
	const { rows } = await inbox.actionablePage({ limit: FIRST }, ctx);
	return new Map(
		rows.flatMap(({ available, conversation, description, why }) =>
			available && conversation ? [[conversation.session, why ? `${description} · ${why}` : description]] : [],
		),
	);
};

const asked = new Shared<ReadonlyMap<string, string> | undefined>(undefined);

/** Finds out `useAsking`'s, for as long as the page is open. */
export function AskingKept() {
	const me = useMe();
	const asking = useInbox<ReadonlyMap<string, string> | undefined>(me?.kind === "person", whose, undefined);
	const now = me !== undefined && me.kind !== "person" ? NOBODY : asking;
	useLayoutEffect(() => asked.set(now), [now]);
	return null;
}

/**
 * The sessions whose question waits on the person, and the question: Pi counts such a one as at rest, as its agent is.
 * `undefined` until that is known.
 */
export const useAsking = () => asked.use();

/** Says on the page that it shows the Inbox alone, and takes Pi's Settings out of Coding, where Pi's own links go. */
export function GlobalsStandAlone() {
	const page = usePageView();
	const inbox = useGlobalPlace() === "inbox";
	useLayoutEffect(() => {
		document.documentElement.toggleAttribute("data-studio-alone", inbox);
		return () => document.documentElement.removeAttribute("data-studio-alone");
	}, [inbox]);
	const inCoding = page.kind === "app" && page.app.id === CodingApp && page.piece[0] === SETTINGS;
	// Pi's own alone: a project's or a session's are that place's, and stay with it.
	const pi =
		inCoding && page.path.length === 1 && page.target?.kind === "workspace" ? page.path[0]?.workspace : undefined;
	useEffect(() => {
		if (pi !== undefined) redirect(settingsPath(pi));
	}, [pi]);
	return null;
}
