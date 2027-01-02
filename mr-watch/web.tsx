// MR watch's page: every watched MR with the sessions that hear of it, and the settings of `/mosa` comments. On the Tasks
// page: under each task its MRs and whether it is ready to finish. Beside a session: what it watches.

import { Button, Field, Heading, Input, Link, Stack } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	appView,
	CheckRow,
	Components,
	ConfirmPopover,
	ErrorLine,
	homePath,
	NotAvailable,
	navigate,
	RowList,
	type ThingViewProps,
	TitleRow,
	useAction,
	useComponent,
	useHeld,
	useLinks,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { RequestLink } from "../pulls/contract.web.ts";
import { offered } from "../replies/contract.web.ts";
import { LoadingStatus, NotReady, PageColumn, Secondary } from "../shared/page.tsx";
import { TaskParts } from "../tasks/contract.web.ts";
import { type Board, MrWatchApp, MrWatchHome, MrWatchKind, type Row, type Settings } from "./contract.ts";
import { WatchedPane } from "./contract.web.ts";
import { MrWatchIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { PILLS } from "./pills.web.ts";
import { mrWatchPlugin } from "./plugin.ts";

const READ = ["board"] as const;
const PAGE = ["board", "settings"] as const;
const HOME_READ = ["thing"] as const;
/** For what only asks whether the reader is let in. */
const NOTHING = [] as const;

export default defineFacet((_host, self) => {
	self.contribute(TaskParts, [{ part: mrWatchPlugin.id("merge-requests"), component: MergeRequests }]);
	self.contribute(SessionParts, [
		sidePart({ token: WatchedPane, title: messages.message("title"), icon: MrWatchIcon, component: SessionPane }),
	]);
	appView(self, { id: MrWatchApp, title: messages.message("title"), icon: MrWatchIcon, component: MrWatchPage });
	homePart(self, { slot: "tile", part: mrWatchPlugin.id("tile"), component: MrWatchTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: mrWatchPlugin.id("rail"), order: 4, component: RailButton },
	]);
	self.contribute(Components, offered(PILLS));
	self.contribute(Translations, messages.translations);
});

type Watched =
	| { readonly kind: "ready"; readonly held: HeldWatch }
	| { readonly kind: "failed"; readonly error: string | undefined }
	| { readonly kind: "waiting" }
	| { readonly kind: "unavailable" };

export function useWatched(): Watched {
	const home = useHeld(MrWatchHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const watch = useThing(MrWatchKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof MrWatchKind>), READ);
	if (watch.kind === "failed") return { kind: "failed", error: watch.error };
	if (home.kind === "failed") return { kind: "failed", error: home.error };
	if (home.kind === "unavailable" || watch.kind === "unavailable") return { kind: "unavailable" };
	return watch.kind === "ready" ? { kind: "ready", held: watch.held } : { kind: "waiting" };
}

/** Opens the request: beside the session when Pull requests is on, else on its forge. */
function RequestName({ row: { url, label } }: { readonly row: Row }) {
	const Beside = useComponent(RequestLink);
	if (Beside !== undefined) return <Beside url={url}>{label}</Beside>;
	return (
		<Link href={url} rel="noreferrer" target="_blank">
			{label}
		</Link>
	);
}

/**
 * One watched MR: its repository in the task, when it was found there, and where it stands. `heard` says how its
 * session hears of it; without it, only a wait for its end is said.
 */
function MergeRequest({ row, heard }: { readonly row: Row; readonly heard?: readonly string[] }) {
	const { t } = useMessages(messages);
	const open = row.lifecycle === "open";
	const said = [
		t(row.lifecycle),
		open && !row.issue ? t(row.pipeline) : "",
		open && row.conflict ? t("conflict") : "",
		open && row.muted ? t("muted") : "",
		...(heard ?? [open && row.untilMerged ? t("waits") : ""]),
		row.held ? t("held") : "",
	];
	return (
		<div data-selectable>
			<Secondary>
				{row.repo === "" ? null : `${row.repo}: `}
				<RequestName row={row} />
				{` · ${said.filter((each) => each !== "").join(", ")}`}
			</Secondary>
			<ErrorLine text={row.problem === "" ? undefined : t("cannotRead", row.problem)} />
		</div>
	);
}

function MergeRequests({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const watched = useWatched();
	if (watched.kind === "failed") return <ErrorLine text={t("cannotLoad", watched.error ?? "")} />;
	// Whoever may not see them has no use for a line about them; a wait says so.
	if (watched.kind === "unavailable") return null;
	if (watched.kind === "waiting") return <LoadingStatus label={t("loading")} />;
	return (
		<SessionRequests
			board={watched.held.data.board}
			gap="xxSmall"
			line={(row) => <MergeRequest key={row.url} row={row} />}
			none={null}
			session={session}
		/>
	);
}

/** What the board says of `session`: whether its work has merged, its requests, and what can't be searched. */
function SessionRequests({
	board,
	session,
	gap,
	line,
	none,
}: {
	readonly board: Board;
	readonly session: SessionId;
	readonly gap: "xxSmall" | "medium";
	/** One request's line. */
	readonly line: (row: Row) => ReactNode;
	/** Stands in when there is nothing to say. */
	readonly none: ReactNode;
}) {
	const { t } = useMessages(messages);
	const rows = board.rows.filter((row) => row.session === session);
	const problems = board.problems.filter((problem) => problem.session === session);
	const ready = board.ready.includes(session);
	if (rows.length === 0 && problems.length === 0 && !ready) return none;
	return (
		<Stack align="stretch" data-mr-watch gap={gap}>
			{ready ? <div data-mr-watch-ready>{t("ready")}</div> : null}
			{rows.map(line)}
			{problems.map(({ repo, words }) => (
				<ErrorLine key={repo} text={`${repo}: ${t("cannotSearch", words)}`} />
			))}
		</Stack>
	);
}

/** Beside a session: every request it hears of, with what a person can do about each. */
function SessionPane({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const watched = useWatched();
	const top = useRef<HTMLDivElement>(null);
	const content = () => {
		if (watched.kind === "failed") return <ErrorLine text={t("cannotLoad", watched.error ?? "")} />;
		if (watched.kind === "unavailable") return <NotAvailable />;
		if (watched.kind === "waiting") return <LoadingStatus label={t("loading")} />;
		const { held } = watched;
		return (
			<SessionRequests
				board={held.data.board}
				gap="medium"
				line={(row) => <PaneRequest held={held} key={row.url} row={row} top={top} />}
				none={<Secondary>{t("noneHere")}</Secondary>}
				session={session}
			/>
		);
	};
	return (
		<PageColumn>
			<div data-mr-watch-pane ref={top} tabIndex={-1}>
				{content()}
			</div>
		</PageColumn>
	);
}

function PaneRequest({
	row,
	held,
	top,
}: {
	readonly row: Row;
	readonly held: HeldWatch;
	/** Where the focus goes once the request is gone. */
	readonly top: RefObject<HTMLDivElement | null>;
}) {
	const { t } = useMessages(messages);
	const heard = [
		row.issue ? t("watching") : row.untilMerged ? t("waiting") : t("owner"),
		row.commands ? t("commandsWait", row.commands) : "",
	];
	return (
		<Stack align="stretch" data-mr-watch-row={row.label} gap="xxSmall">
			<MergeRequest heard={heard} row={row} />
			<WatchButtons held={held} row={row} top={top} />
		</Stack>
	);
}

/** Mute and stop for one session's watch of a request, for whoever may manage them. */
function WatchButtons({
	row,
	held,
	top,
}: {
	readonly row: Row;
	readonly held: HeldWatch;
	readonly top: RefObject<HTMLDivElement | null>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const manage = held.can.manage;
	if (manage === undefined) return null;
	const { session, url, label } = row;
	const name = row.name ?? t("unnamed");
	const muted = row.muted === true;
	const stop = async () => {
		const result = await action.run((ctx) => manage.stopFor({ session, url }, ctx));
		if (result.kind === "done") top.current?.focus();
	};
	return (
		<Stack align="stretch" gap="xxSmall">
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Button
					aria-label={muted ? t("unmuteOf", name, label) : t("muteOf", name, label)}
					data-mr-watch-mute
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => manage.muteFor({ session, url, muted: !muted }, ctx))}
					pending={action.pending}
				>
					{muted ? t("unmute") : t("mute")}
				</Button>
				<ConfirmPopover
					act={t("stop")}
					data={{ "data-mr-watch-ask": "" }}
					onConfirm={stop}
					text={t("stopText", name)}
					title={t("stopTitle", label)}
					trigger={
						<Button aria-label={t("stopOf", name, label)} data-mr-watch-stop hierarchy="tertiary">
							{t("stop")}
						</Button>
					}
				/>
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Three checks on a line, one to the side. */
const REQUESTS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "blue"],
		[0, 1, "blue"],
		[0, 2, "blue"],
		[0, 3, "blue"],
		[0, 4, "blue"],
		[2, 1, "yellow"],
		[3, 2, "yellow"],
		[4, 3, "coral"],
		[4, 4, "coral"],
	],
};

/** The tile, for owners only (`MrWatchHome` admits nobody else). */
function MrWatchTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useHeld(MrWatchHome, {}, NOTHING).kind === "ready";
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: REQUESTS, path: homePath([], MrWatchApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

/** In the coding app's sidebar, for owners only. */
function RailButton() {
	const { t } = useMessages(messages);
	if (useHeld(MrWatchHome, {}, NOTHING).kind !== "ready") return null;
	return (
		<Button
			data-mr-watch-open
			hierarchy="tertiary"
			iconStart={<MrWatchIcon />}
			onClick={() => navigate(homePath([], MrWatchApp))}
			style={{ justifyContent: "start", width: "100%" }}
		>
			{t("title")}
		</Button>
	);
}

function MrWatchPage() {
	const { t } = useMessages(messages);
	const home = useHeld(MrWatchHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const thing = id === "" ? undefined : (id as IdOf<typeof MrWatchKind>);
	const watch = useThing(MrWatchKind, PI_WORKSPACE, thing, PAGE);
	const heading = useRef<HTMLHeadingElement>(null);
	if (watch.kind !== "ready") return <NotReady holds={[home, watch]} loading={t("loading")} />;
	const { rows, problems } = watch.held.data.board;
	/** One entry per request, the open ones first, each with its owner before those that wait. */
	const requests = [...Map.groupBy(rows, (row) => row.url).values()]
		.map((watches) => watches.toSorted((a, b) => Number(a.untilMerged) - Number(b.untilMerged)))
		.sort(
			([a], [b]) =>
				Number(a!.lifecycle !== "open") - Number(b!.lifecycle !== "open") || a!.label.localeCompare(b!.label),
		);
	return (
		<PageColumn>
			<div ref={heading} tabIndex={-1}>
				<TitleRow level={1} name={t("title")} />
			</div>
			{requests.length === 0 ? <Secondary>{t("none_watched")}</Secondary> : null}
			{requests.map((watches) => (
				<Request heading={heading} held={watch.held} key={watches[0]!.url} watches={watches} />
			))}
			{problems.length === 0 ? null : (
				<Stack align="stretch" gap="small">
					<Heading level={2}>{t("searchProblems")}</Heading>
					{problems.map(({ session, repo, words, name }) => (
						<ErrorLine key={`${session} ${repo}`} text={`${name ?? t("unnamed")}, ${repo}: ${words}`} />
					))}
				</Stack>
			)}
			<CommandForm held={watch.held} />
		</PageColumn>
	);
}

type Heard = {
	readonly held: HeldWatch;
	/** Where the focus goes once a session's line is gone. */
	readonly heading: RefObject<HTMLDivElement | null>;
};

/** One request: where it stands, and every session that hears of it. */
function Request({ watches, ...rest }: Heard & { readonly watches: readonly Row[] }) {
	const { t } = useMessages(messages);
	const first = watches[0]!;
	const open = first.lifecycle === "open";
	const said = [
		t(first.lifecycle),
		open && !first.issue ? t(first.pipeline) : "",
		open && watches.some((row) => row.conflict) ? t("conflict") : "",
	];
	const problem = watches.find((row) => row.problem !== "")?.problem;
	return (
		<Stack align="stretch" data-mr-watch-request={first.label} gap="small">
			<div data-selectable>
				<Heading level={2}>
					<Link href={first.url} rel="noreferrer" target="_blank">
						{first.label}
					</Link>
				</Heading>
				<Secondary>{said.filter((each) => each !== "").join(", ")}</Secondary>
				{open && !first.issue && first.untilMerged ? <Secondary>{t("noOwner")}</Secondary> : null}
				<ErrorLine text={problem === undefined ? undefined : t("cannotRead", problem)} />
			</div>
			{watches.map((row) => (
				<Listener key={row.session} row={row} {...rest} />
			))}
		</Stack>
	);
}

function Listener({ row, held, heading }: Heard & { readonly row: Row }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { session } = row;
	const name = row.name ?? t("unnamed");
	const muted = row.muted === true;
	const said = [
		row.issue ? t("watching") : row.untilMerged ? t("waiting") : t("owner"),
		row.repo,
		muted ? t("muted") : "",
		row.archived ? t("archived") : "",
		row.held ? t("held") : "",
		row.commands ? t("commandsWait", row.commands) : "",
	];
	return (
		<Stack align="stretch" data-mr-watch-listener={name} gap="xxSmall">
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<div style={{ flex: "1 1 12rem", overflowWrap: "anywhere" }}>
					<div>{name}</div>
					<Secondary>{said.filter((each) => each !== "").join(" · ")}</Secondary>
				</div>
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					{row.archived ? null : (
						<Button
							aria-label={t("openSession", name)}
							hierarchy="tertiary"
							onClick={() =>
								links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })
							}
						>
							{t("openButton")}
						</Button>
					)}
					<WatchButtons held={held} row={row} top={heading} />
				</Stack>
			</Stack>
		</Stack>
	);
}

type HeldWatch = ThingViewProps<typeof MrWatchKind, typeof READ>["held"];
type HeldPage = ThingViewProps<typeof MrWatchKind, typeof PAGE>["held"];

/** Whether `/mosa` comments are taken. Turning them on gives whoever can write as the person their authority. */
function CommandForm({ held }: { readonly held: HeldPage }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const saved = held.data.settings;
	const action = useAction(held);
	const now = JSON.stringify(saved);
	/** What the person changed, and the settings they changed it over; none: the fields follow what is saved. */
	const [edit, setEdit] = useState<{ readonly draft: Settings; readonly over: string }>();
	if (manage === undefined) return null;
	const { commands, prefix } = edit?.draft ?? saved;
	const change = (part: Partial<Settings>) =>
		setEdit({ draft: { commands, prefix, ...part }, over: edit?.over ?? now });
	const changed = edit !== undefined && edit.over !== now;
	const save = async () => {
		// Saved elsewhere meanwhile: the first press only says that the person has seen it.
		if (changed) return setEdit({ ...edit, over: now });
		const result = await action.run((ctx) => manage.configure({ commands, prefix: prefix.trim() }, ctx));
		if (result.kind === "done") setEdit(undefined);
	};
	return (
		<details data-mr-watch-settings>
			<summary>{t("settings")}</summary>
			<Stack align="stretch" gap="medium" style={{ paddingBlock: "var(--semantic-dimension-space-padding-medium)" }}>
				<RowList>
					<CheckRow
						checked={commands}
						data={{ "data-mr-watch-commands": "" }}
						description={t("commandsRisk", prefix)}
						label={t("commands", prefix)}
						onChange={(on) => change({ commands: on })}
					/>
				</RowList>
				<Field.Root>
					<Field.Label>{t("prefix")}</Field.Label>
					<Input onValueChange={(value: string) => change({ prefix: value })} value={prefix} />
				</Field.Root>
				{changed ? <ErrorLine text={t("settingsChanged", saved.prefix)} /> : null}
				<Stack direction="row" gap="small">
					<Button
						data-mr-watch-save
						disabled={edit === undefined || prefix.trim() === ""}
						hierarchy="secondary"
						onClick={save}
						pending={action.pending}
					>
						{t("save")}
					</Button>
					{edit === undefined ? null : (
						<Button disabled={action.pending} hierarchy="tertiary" onClick={() => setEdit(undefined)}>
							{t("cancel")}
						</Button>
					)}
				</Stack>
				<ErrorLine text={action.error} />
			</Stack>
		</details>
	);
}
