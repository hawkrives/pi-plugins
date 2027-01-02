// One pull request, merge request, or issue: its name and where it stands, over its parts.

import { Button, Heading, IconButton, Link, Stack, Tabs } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { CloudSyncIcon, ErrorLine, plugin, useAction, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { LoadingStatus, PageColumn, Secondary } from "../shared/page.tsx";
import { Acts } from "./acts.tsx";
import { isGoing } from "./checks.ts";
import { ChangedFiles } from "./code.tsx";
import type { Item } from "./contract.ts";
import { Checks } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { type Pick, pickIn } from "./picked.ts";
import { pullsPlugin } from "./plugin.ts";
import styles from "./pulls.module.css";
import type { Reader } from "./reader.ts";
import { Said, useWhen, Written } from "./said.tsx";
import { SendSheet, useSender } from "./send.tsx";

/** How often one whose checks run is read again, while it is on screen. */
const AGAIN_MS = 30_000;

type Props = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly reader: Reader;
	readonly url: string;
};

/** What is at `url`, read again as its checks go on, or the forge works out whether it can be merged. `turn` counts the person's own refreshes. */
function useItem(reader: Reader, url: string, root: { readonly current: HTMLElement | null }) {
	const action = useAction(reader);
	const [item, setItem] = useState<Item>();
	const [turn, setTurn] = useState(0);
	const read = useEffectEvent(async () => {
		const result = await action.run((ctx) => reader.read({ url }, ctx));
		if (result.kind !== "done") return;
		// The same answer keeps its object, so that nothing is drawn again.
		setItem((shown) => (JSON.stringify(shown) === JSON.stringify(result.value) ? shown : result.value));
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a turn is a reading.
	useEffect(() => {
		void read();
	}, [turn]);
	const going = item?.pull?.checks.some(isGoing) === true || item?.pull?.merging === "unknown";
	useEffect(() => {
		if (!going) return;
		const timer = setInterval(() => {
			const shown = document.visibilityState === "visible" && root.current?.offsetParent !== null;
			if (shown) void read();
		}, AGAIN_MS);
		return () => clearInterval(timer);
	}, [going, root]);
	return { item, turn, error: action.error, pending: action.pending, refresh: () => setTurn((last) => last + 1) };
}

export function ItemView({ session, conversation, reader, url }: Props) {
	const { t } = useMessages(messages);
	const root = useRef<HTMLDivElement>(null);
	const title = useRef<HTMLDivElement>(null);
	const { item, turn, error, pending, refresh } = useItem(reader, url, root);
	const sender = useSender(session, conversation);
	const [picked, setPicked] = useState<Pick>();
	const pick = sender === undefined ? undefined : setPicked;
	if (item === undefined) {
		return (
			<PageColumn>
				<LoadingStatus label={error === undefined ? t("loading") : undefined} />
				<ErrorLine text={error} />
				{error === undefined ? null : (
					<Stack direction="row" gap="small">
						<Button hierarchy="secondary" onClick={refresh} pending={pending}>
							{t("refresh")}
						</Button>
						<Link href={url} rel="noreferrer" target="_blank">
							{url}
						</Link>
					</Stack>
				)}
			</PageColumn>
		);
	}
	return (
		<div className={styles.view} data-pulls-item={item.label} ref={root}>
			<div className={styles.head}>
				<Head item={item} title={title} />
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					{pick === undefined ? null : (
						<Button
							data-pulls-send
							density="compact"
							hierarchy="secondary"
							onClick={() =>
								pick(
									pickIn(root.current, (path, lines) => t("linesOf", path, lines)) ?? {
										at: "",
										link: item.url,
										text: "",
									},
								)
							}
							// A press would end the selection first.
							onPointerDown={(event) => event.preventDefault()}
						>
							{t("send")}
						</Button>
					)}
					<Acts
						item={item}
						onDone={refresh}
						reader={reader}
						standing={(pull) => <Standing pull={pull} />}
						title={title}
					/>
					<Link href={item.url} rel="noreferrer" target="_blank">
						{t("onForge", item.forge)}
					</Link>
					<IconButton
						aria-label={t("refresh")}
						data-pulls-refresh
						density="compact"
						hierarchy="tertiary"
						onClick={refresh}
						disabled={pending}
						title={t("refresh")}
					>
						<CloudSyncIcon />
					</IconButton>
				</Stack>
				<ErrorLine text={error} />
			</div>
			{item.pull === undefined ? (
				<Column>
					<Summary item={item} />
					<Heading level={3}>{t("comments")}</Heading>
					<Timeline item={item} onPick={pick} />
				</Column>
			) : (
				<Parts item={item} onPick={pick} pull={item.pull} reader={reader} turn={turn} />
			)}
			{picked === undefined || sender === undefined ? null : (
				<SendSheet
					excerpt={{ label: item.label, title: item.title, ...picked }}
					onClose={() => setPicked(undefined)}
					sender={sender}
				/>
			)}
		</div>
	);
}

function Head({ item, title }: { readonly item: Item; readonly title: RefObject<HTMLDivElement | null> }) {
	const { t } = useMessages(messages);
	const when = useWhen();
	return (
		<div>
			<div className={styles.title} ref={title} tabIndex={-1}>
				<Heading level={2}>{item.title}</Heading>
			</div>
			<Secondary>
				<strong>{t(`state_${item.state}`)}</strong>
				{` · ${item.label} · ${t("opened", item.author, when(item.at))}`}
			</Secondary>
			{item.pull === undefined ? null : <Secondary>{t("branches", item.pull.from, item.pull.into)}</Secondary>}
		</div>
	);
}

/** One reading column that scrolls. */
function Column({ children }: { readonly children: ReactNode }) {
	return (
		<div className={styles.scrolls}>
			<div className={styles.column}>{children}</div>
		</div>
	);
}

const PARTS = ["summary", "timeline", "code", "checks"] as const;
type Part = (typeof PARTS)[number];

/** The part each one shows. Pi draws a session anew when its page turns narrow or wide. */
const ShownPart = plugin(pullsPlugin.name).pageSlot<Part>("part", { initial: "summary" });

function Parts({
	item,
	pull,
	reader,
	turn,
	onPick,
}: {
	readonly item: Item;
	readonly pull: NonNullable<Item["pull"]>;
	readonly reader: Reader;
	readonly turn: number;
	readonly onPick: ((pick: Pick) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const [part, setPart] = usePageSlot(ShownPart, item.url);
	/** Those opened so far stay drawn, so that going back to one finds it as it was. */
	const [seen, setSeen] = useState<ReadonlySet<Part>>(new Set<Part>([part]));
	/** The file a comment's place leads to; `press` tells two presses on one place apart. */
	const [goal, setGoal] = useState<{ readonly path: string; readonly press: number }>();
	const show = (next: Part) => {
		setPart(next);
		setSeen((before) => (before.has(next) ? before : new Set([...before, next])));
	};
	const failed = pull.checks.filter((check) => check.state === "failed").length;
	const names: Record<Part, string> = {
		summary: t("summary"),
		timeline: t("timeline", item.entries.length),
		code: t("code", pull.files),
		checks: t("checks", failed),
	};
	const bodies: Record<Part, () => ReactNode> = {
		summary: () => <Summary item={item} />,
		timeline: () => (
			<Timeline
				item={item}
				onPick={onPick}
				onPlace={(path) => {
					setGoal((last) => ({ path, press: (last?.press ?? 0) + 1 }));
					show("code");
				}}
			/>
		),
		code: () => <ChangedFiles goal={goal} item={item} reader={reader} turn={turn} />,
		checks: () => <Checks checks={pull.checks} more={pull.moreChecks} reader={reader} />,
	};
	return (
		<Tabs.Root className={styles.parts} onValueChange={(next) => show(next as Part)} value={part}>
			<Tabs.List aria-label={t("parts")} className={styles.tabs}>
				{PARTS.map((each) => (
					<Tabs.Tab
						aria-label={each === "checks" ? t("checksSaid", failed) : undefined}
						data-pulls-part={each}
						key={each}
						value={each}
					>
						{names[each]}
					</Tabs.Tab>
				))}
				<Tabs.Indicator />
			</Tabs.List>
			{PARTS.map((each) => (
				<Tabs.Panel className={styles.scrolls} data-pulls-panel={each} keepMounted key={each} value={each}>
					<div className={each === "code" ? styles.wide : styles.column}>
						{seen.has(each) ? bodies[each]() : null}
					</div>
				</Tabs.Panel>
			))}
		</Tabs.Root>
	);
}

/** Where a pull request stands, in a line each. */
function Standing({ pull }: { readonly pull: NonNullable<Item["pull"]> }) {
	const { t } = useMessages(messages);
	const failed = pull.checks.filter((check) => check.state === "failed").length;
	const going = pull.checks.filter(isGoing).length;
	const lines = [
		pull.review === "" ? "" : t(`review_${pull.review}`),
		pull.conflict ? t("conflict", pull.into) : "",
		pull.ways.length > 0 && pull.merging !== "ready" ? t(`merging_${pull.merging}`) : "",
		failed > 0 ? t("checksFailed", failed) : "",
		going > 0 ? t("checksGoing", going) : "",
		pull.checks.length > 0 && failed + going === 0 ? t("checksPassed") : "",
		t("size", pull.files, pull.added, pull.removed),
	].filter((line) => line !== "");
	return (
		<ul className={styles.standing} data-pulls-standing>
			{lines.map((line) => (
				<li key={line}>{line}</li>
			))}
		</ul>
	);
}

function Summary({ item }: { readonly item: Item }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap="medium">
			{item.pull === undefined ? null : <Standing pull={item.pull} />}
			{item.labels.length === 0 ? null : <Secondary>{t("labels", item.labels.join(", "))}</Secondary>}
			{item.body.trim() === "" ? (
				<Secondary>{t("noBody")}</Secondary>
			) : (
				<div data-pulls-at={t("commentBy", item.author)} data-pulls-body data-pulls-url={item.url}>
					<Written home={item.home} text={item.body} />
				</div>
			)}
		</Stack>
	);
}

function Timeline({
	item,
	onPick,
	onPlace,
}: {
	readonly item: Item;
	readonly onPick: ((pick: Pick) => void) | undefined;
	readonly onPlace?: (path: string) => void;
}) {
	const { t } = useMessages(messages);
	if (item.entries.length === 0) return <Secondary>{t("nothingSaid")}</Secondary>;
	return (
		<Stack align="stretch" gap="large">
			{item.older ? <Secondary>{t("older")}</Secondary> : null}
			{item.entries.map((entry) => (
				<Said entry={entry} home={item.home} key={entry.id} onPick={onPick} onPlace={onPlace} />
			))}
		</Stack>
	);
}
