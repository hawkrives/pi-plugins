// One row of Home: a session as its creature, anything else as its icon; its name, one line where there is something to
// say, and at the end when.
import { type SelectionRow, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Destination,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	usePreHold,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, useMemo, useRef, useState } from "react";
import { useKept } from "./acts-kept.tsx";
import type { Entry } from "./agenda.ts";
import { holdAhead, mainOf } from "./ahead.ts";
import type { SessionRow } from "./awake.ts";
import { CreatureTile } from "./creature.tsx";
import { type Doing, doingOf } from "./doing.ts";
import styles from "./home.module.css";
import { messages } from "./messages.ts";
import { IN_CODING, type usePlaces } from "./whereabouts.ts";

/** What the entries are of, as Pi's lists have them. */
export type Known = Pick<ReturnType<typeof usePlaces>, "appOf" | "placeOf" | "unplaced" | "appAlong"> & {
	readonly session: (id: string) => SessionRow | undefined;
	readonly thing: (id: string) => SelectionRow<ThingId> | undefined;
};

export function Row({ entry, known, says }: { readonly entry: Entry; readonly known: Known; readonly says: boolean }) {
	const { of, group, name, line, at } = entry;
	const kindIcon = useKindIcon();
	const preHold = usePreHold();
	const href = useHref(entry, known);
	// A session another plugin keeps may open its own way (an assistant's popup), not as a page in Coding.
	const kept = useKept();
	const opens =
		of.is === "session"
			? [...kept.values()].flat().find(({ session }) => session === of.session.id)?.open
			: undefined;
	const about = entry.says === undefined ? undefined : known.session(entry.says);
	const row =
		of.is === "session" ? known.session(of.session.id) : of.is === "thing" ? known.thing(of.thing.id) : undefined;
	const place = row === undefined ? "" : known.placeOf(row);
	return (
		<a
			className={styles.row}
			data-studio-card={of.is === "session" ? of.session.id : entry.key}
			href={href}
			onClick={(event) => {
				if (opens === undefined || event.metaKey || event.ctrlKey || event.shiftKey) return;
				event.preventDefault();
				opens();
			}}
			onPointerDown={() => {
				if (of.is === "session" && row !== undefined)
					holdAhead(preHold, { session: row.row as WorkspaceId, main: mainOf(row.summary) });
			}}
		>
			{of.is === "session" ? (
				<CreatureTile id={of.session.id} mood={entry.waits ? "wants" : of.session.mood} size={24} stand="card" />
			) : (
				<Sign Icon={of.is === "given" ? of.row.Icon : kindIcon(row?.kind as SelectionRow["kind"])} group={group} />
			)}
			<span className={styles.words}>
				<span className={styles.name} data-studio-name="">
					{name}
				</span>
				{line !== undefined && line !== "" ? (
					<Line>{line}</Line>
				) : says && about !== undefined ? (
					<At failed={of.is === "session" && of.session.mood === "failed"} row={about} working={group === "now"} />
				) : null}
			</span>
			<span className={styles.meta}>
				{place === "" || place === name ? null : <span className={styles.place}>{place}</span>}
				{group !== "next" ? (
					<TimeAgo at={at as SelectionRow["touchedAt"]} className={styles.time} />
				) : at > Date.now() ? (
					<Clock at={at} />
				) : null}
			</span>
		</a>
	);
}

/** Where a press goes: to what it is of, in the app of the place it is in. */
function useHref({ of }: Entry, { session, thing, appOf, unplaced, appAlong }: Known): string {
	const links = useLinks();
	const row = of.is === "thing" ? thing(of.thing.id) : undefined;
	const target = row === undefined ? undefined : ({ kind: "thing", workspace: row.parent, thing: row.row } as const);
	// Made in a session Home doesn't list (a coordinator's thread, days ago): where it sits says the app.
	const located = useLocate(row !== undefined && unplaced(row) ? target : undefined);
	const inApp = (placed: Pick<SessionRow, "parent"> | undefined): Destination => {
		const app = placed === undefined ? undefined : appOf(placed);
		return app === undefined ? IN_CODING : { kind: "app", app };
	};
	if (of.is === "session") {
		const { id } = of.session;
		return links.href({ kind: "workspace", workspace: id as WorkspaceId }, inApp(session(id)));
	}
	if (of.is === "given") return of.row.href;
	if (target === undefined) return "";
	if (located.kind !== "ready") return links.href(target, inApp(row));
	return links.href(target, { kind: "app", app: appAlong(located.path.map(({ kind }) => kind)) });
}

/** What is no session has its icon where a session has its creature. */
function Sign({ Icon, group }: { readonly Icon: ComponentType; readonly group: Entry["group"] }) {
	return (
		<span aria-hidden="true" className={styles.sign} data-studio-wants={group === "needs" ? "" : undefined}>
			<Icon />
		</span>
	);
}

function Clock({ at }: { readonly at: number }) {
	const { locale } = useMessages(messages);
	return (
		<time className={styles.time} dateTime={new Date(at).toISOString()}>
			{new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at)}
		</time>
	);
}

function Line({ children }: { readonly children: string }) {
	// What was there as the row came is simply there.
	const [first] = useState(children);
	const changed = useRef(false);
	changed.current ||= children !== first;
	return (
		<span className={styles.line}>
			<span className={styles.said} data-studio-came={changed.current ? "" : undefined} key={children}>
				{children}
			</span>
		</span>
	);
}

const VIEW = ["view"] as const;

/** What it is doing, or the words it waits on. */
function At({
	row,
	working,
	failed,
}: {
	readonly row: SessionRow;
	readonly working: boolean;
	readonly failed: boolean;
}) {
	const { t } = useMessages(messages);
	const conversation = mainOf(row.summary);
	const hold = useHeld(AgentConversation, { session: sessionOf(row.row), conversation }, VIEW);
	const view = hold.kind === "ready" ? hold.held.data.view : null;
	const doing = useMemo(() => doingOf(view), [view]);
	const say = (now: Doing | undefined): string => {
		if (now === undefined) return working ? t("thinking") : failed ? t("failed") : "";
		switch (now.kind) {
			case "said":
				return now.text;
			case "script":
				return t("script");
			case "does":
				return t(now.verb, now.what);
		}
	};
	return <Line>{say(doing)}</Line>;
}
