// Home: ask for anything, or go on with what is there in all of Pi. Pi's own start composer, and under it one calm list
// (`agenda.ts`): what needs the person, what is at work, what comes up today, and a few of what was last touched, of
// every kind. The sessions and Pi's own documents and boards are read here, the rest is what other plugins have.
import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useAction, useLinks, useMessages, useSelection, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useMemo, useState } from "react";
import { useKept } from "./acts-kept.tsx";
import { agenda, type Entry, fewOf, GROUPS, type Group } from "./agenda.ts";
import { moodOf, type SessionRow, useAwake } from "./awake.ts";
import { AskingKept, useAsking } from "./globals.ts";
import styles from "./home.module.css";
import { GivenSources, useGiven } from "./home-given.tsx";
import { type Known, Row } from "./home-row.tsx";
import { useStill } from "./home-still.ts";
import { messages } from "./messages.ts";
import { studioPlugin } from "./plugin.ts";
import { MadeThings, RecentSessions } from "./sessions.ts";
import { IN_CODING, usePlaces } from "./whereabouts.ts";

const INFO = ["info"] as const;
const LIST = { workspace: PI_WORKSPACE, screen: studioPlugin.id("home") };
const NONE: readonly never[] = [];
const NOBODY: ReadonlyMap<string, string> = new Map();
/** How many of the last things show at first, and of one kind while there are others. */
const FEW = 5;
const SAME = 3;
/** How many say what they are at: each holds its conversation, which runs already. */
const SAYING = 6;
/** How long the list waits to come whole (ms), as on a busy machine; what is later still joins it. */
const WHOLE = 2500;

const HEADINGS = { needs: "needs", now: "working", next: "next", last: "earlier" } as const satisfies Record<
	Group,
	string
>;

export function HomeView() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const root = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const links = useLinks();
	const list = useList();
	// What is begun here goes on in Coding.
	const started = (session: SessionId) => links.open({ kind: "workspace", workspace: session }, IN_CODING);
	return (
		// With nothing to list it is the start of everything, and greets.
		<div className={styles.home} data-studio-listed={list.empty ? undefined : ""} data-studio-home="">
			<div className={styles.start}>
				{root === undefined ? null : <StartComposer onStarted={started} place={root} />}
			</div>
			{list.view}
		</div>
	);
}

/** What Home reads itself. */
function useRead() {
	const awake = useAwake();
	const recent = useSelection(RecentSessions, LIST);
	const made = useSelection(MadeThings, LIST);
	const [sessions, things] = [recent.kind === "ready" ? recent.rows : NONE, made.kind === "ready" ? made.rows : NONE];
	const rows = useMemo(
		() => new Map([...sessions, ...awake].map((row): [string, SessionRow] => [row.row, row])),
		[sessions, awake],
	);
	const places = usePlaces(useMemo(() => [...rows.values(), ...things], [rows, things]));
	return { recent, made, things, rows, places };
}

/** Holds all of it from the page's start, so that Home stands at once whenever a person comes back to it. */
export function HomeKept() {
	useRead();
	return (
		<>
			<AskingKept />
			<GivenSources />
		</>
	);
}

function useList() {
	const { t } = useMessages(messages);
	const { recent, made, things, rows, places } = useRead();
	const { loading, appOf, placeOf, unplaced, appAlong } = places;
	const asked = useAsking();
	const asking = asked ?? NOBODY;
	const { given, told } = useGiven();
	const action = useAction();
	const [all, setAll] = useState(false);
	const kept = useKept();
	const keeps = useMemo(() => new Set([...kept.values()].flat().map(({ session }) => session)), [kept]);

	const groups = useMemo(
		() =>
			agenda({
				// Another app's are there, and one a plugin keeps for itself (an assistant, at his face), but for a question:
				// that waits on the person wherever it was asked.
				sessions: [...rows.values()]
					.filter((row) =>
						asking.has(sessionOf(row.row))
							? appOf(row) !== undefined
							: appOf(row) === CodingApp && !keeps.has(row.row),
					)
					.map((row) => ({ id: row.row, name: row.name, mood: moodOf(row), at: row.touchedAt })),
				asking,
				things: things.map(({ row, kind, name, touchedAt }) => ({ id: row, kind, name, at: touchedAt })),
				given,
			}),
		[rows, appOf, asking, things, given, keeps],
	);
	const known: Known = {
		session: (id) => rows.get(id),
		thing: (id) => things.find(({ row }) => row === id),
		appOf,
		placeOf,
		unplaced,
		appAlong,
	};

	const there = recent.kind !== "loading" && made.kind !== "loading" && !loading && told && asked !== undefined;
	const whole = useWhole(there);
	/** It comes in only where it was waited for. */
	const [comes] = useState(!there);
	const last = all ? groups.last : fewOf(groups.last, FEW, SAME);
	const more = groups.last.length > last.length || (all && recent.kind === "ready" && recent.moreAfter);
	const { shown, hands, loosen } = useStill(
		GROUPS.flatMap((group) => {
			const entries: readonly Entry[] = group === "last" ? last : groups[group];
			return entries.length === 0 ? [] : [{ group, entries }];
		}),
		whole,
	);
	const saying = new Set([...groups.needs, ...groups.now].filter(({ says }) => says !== undefined).slice(0, SAYING));
	return {
		empty: whole && shown.length === 0,
		view: (
			<>
				{!whole || shown.length === 0 ? null : (
					<div className={styles.list} data-studio-rises={comes ? "" : undefined} {...hands}>
						{shown.map(({ group, entries }) => (
							<section className={styles.group} data-studio-group={group} key={group}>
								{/* One group alone needs no name. */}
								{shown.length === 1 ? null : <h2 className={styles.heading}>{t(HEADINGS[group])}</h2>}
								<ul className={styles.rows}>
									{entries.map((entry) => (
										<li key={entry.key}>
											<Row entry={entry} known={known} says={saying.has(entry)} />
										</li>
									))}
								</ul>
							</section>
						))}
						{more ? (
							<Button
								className={styles.more}
								hierarchy="tertiary"
								onClick={() => {
									if (!all) {
										setAll(true);
										loosen();
									} else if (recent.kind === "ready") action.run((ctx) => recent.more(ctx));
								}}
								pending={action.pending}
							>
								{t("more")}
							</Button>
						) : null}
					</div>
				)}
			</>
		),
	};
}

/** Whether to draw the list: once `all` of it is there, or after a moment, and from then on. */
function useWhole(all: boolean): boolean {
	const [whole, setWhole] = useState(all);
	if (all && !whole) setWhole(true);
	useEffect(() => {
		if (whole) return;
		const timer = setTimeout(() => setWhole(true), WHOLE);
		return () => clearTimeout(timer);
	}, [whole]);
	return whole;
}
