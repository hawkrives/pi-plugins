// The sidebar, over Pi's own model of it: the same sections, rows, menus, folds and drags, every other plugin's among
// them. What differs is the look the model gives its rows (a session starts with its creature, a folded place shows who
// is awake in it), New at the top, and one lifted card that glides to the row in use.
import { Button, IconButton } from "@earendil-works/elanor-react";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project, messages as piMessages } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	AddIcon,
	AddThing,
	ArchiveIcon,
	Menu,
	MoreHorizIcon,
	navigate,
	Recommended,
	RowList,
	RowSheet,
	useAction,
	useKindIcon,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePageView,
	usePopup,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentProps, type ComponentType, Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useGivenToName } from "./acts.tsx";
import { type Kept, menusOf, useKept } from "./acts-kept.tsx";
import { NEW, startPath } from "./addresses.ts";
import { MOOD_WORDS, moodOf, useAwake } from "./awake.ts";
import { CreatureTile, EmptyTile } from "./creature.tsx";
import { useGlide } from "./glide.ts";
import { useListed } from "./listed.ts";
import { messages } from "./messages.ts";
import { useOpenedInSight } from "./opened.ts";
import styles from "./rail.module.css";
import { SessionSigns } from "./session-signs.tsx";

type LevelFacts = Extract<ReturnType<RailModel["source"]["useFacts"]>, { readonly kind: "ready" }>["value"];
type RowLook = ReturnType<RailModel["look"]>;

export function StudioRail({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(piMessages);
	const text = useMessageText();
	const nav = useRef<HTMLElement>(null);
	const card = useGlide(nav);
	useOpenedInSight(nav);
	const kept = useKept();
	const shown = useMemo(() => withCreatures(model, kept), [model, kept]);
	useGivenToName(shown);
	const header = shown.sections.filter((section) => section.slot === "header");
	const body = shown.sections.filter((section) => section.slot === "body");
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={shown.root} data-studio-rail="" ref={nav}>
			<span aria-hidden="true" className={styles.card} ref={card} />
			<div className={styles.top} data-coding-rail-actions="">
				<New model={shown} />
				{header.map(({ part, component: Section }) => (
					<Fragment key={part}>
						<Section model={shown} root={shown.root} />
					</Fragment>
				))}
			</div>
			<div className={styles.body} data-coding-browse="">
				{body.map(({ part, title, component: Section }) => (
					<section className={styles.section} data-coding-section={part} key={part}>
						{title === undefined ? null : <h3 className={styles.heading}>{text(title)}</h3>}
						<Section model={shown} root={shown.root} />
					</section>
				))}
			</div>
		</nav>
	);
}

/** The model, its rows looking as above. Every other part of it is Pi's. */
function withCreatures(given: RailModel, kept: Kept): RailModel {
	const model = { ...given, menus: menusOf(given.menus, kept) };
	return {
		...model,
		look: (row) => {
			const look = model.look(row);
			if (row.kind !== "workspace" || row.presence.kind !== "present") return look;
			if (row.workspaceKind !== SessionWorkspace.name)
				return look.line === undefined ? { ...look, line: InsideOf(model) } : look;
			// With its things shown a session folds; its creature then stands where the fold's icon does.
			const lead: RowLook["lead"] = look.lead === "disclosure" ? "fold" : "icon";
			// The creature says how the session is, so its end keeps its time.
			return {
				...look,
				lead,
				icon: { kind: "row", component: SessionLead },
				line: EndOf(model, look.line),
				mark: undefined,
			};
		},
	};
}

function SessionLead({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const lead = useRef<HTMLSpanElement>(null);
	useListed(lead, row.kind === "workspace" && row.presence.kind === "present" ? row : undefined);
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	const mood = moodOf(row.presence);
	// Asleep is nothing to say.
	const said = mood === "asleep" ? {} : { "aria-label": t(MOOD_WORDS[mood]), role: "img" };
	return (
		<span {...said} className={styles.lead} data-studio-mood={mood} ref={lead}>
			<CreatureTile id={row.workspace} mood={mood} />
		</span>
	);
}

/** One component per state, as a row is drawn again whenever its look's component changes. */
const insides = new WeakMap<RailModel["state"], NonNullable<RowLook["line"]>>();

function InsideOf({ state }: RailModel): NonNullable<RowLook["line"]> {
	let Inside = insides.get(state);
	if (Inside === undefined) {
		Inside = function Inside({ row }) {
			const folded = state.useOpening(row.workspace) === "folded";
			return folded ? <WhoIsInside place={row.workspace} /> : null;
		};
		insides.set(state, Inside);
	}
	return Inside;
}

/** The menus as they are now, by the list they are of: a row's end keeps its component. */
const menus = new WeakMap<RailModel["state"], RailModel["menus"]>();
const ends = new WeakMap<RailModel["state"], NonNullable<RowLook["line"]>>();

/** Whether nothing goes on in a session: only then how its work stands is worth a sign. */
const isQuiet = (row: RailRow) =>
	row.kind === "workspace" &&
	row.presence.kind === "present" &&
	row.presence.attention !== "needs-you" &&
	!["working", "failed"].includes(moodOf(row.presence));

/** A session row's end: Pi's own (`Own`, its time), and to be put away in its place under the pointer. */
function EndOf(model: RailModel, Own: RowLook["line"]): NonNullable<RowLook["line"]> {
	const { state } = model;
	menus.set(state, model.menus);
	let End = ends.get(state);
	if (End === undefined) {
		End = function End({ row }) {
			const narrow = useNarrowViewport();
			const now = menus.get(state);
			return (
				<>
					{isQuiet(row) ? <SessionSigns session={row.workspace} /> : null}
					{Own === undefined ? null : <Own row={row} />}
					{/* A phone has no right click, so its rows keep their menu's button. */}
					{narrow || now === undefined ? null : <PutAway menus={now} row={row} />}
				</>
			);
		};
		ends.set(state, End);
	}
	return End;
}

const ARCHIVE = "pi.coding.archive";
const LOADING = { kind: "loading" } as const;

/** Archive, at once: Pi's own of the row's menu, which a right click still has whole. It comes back from the Archive. */
function PutAway({ row, menus }: { readonly row: RailRow; readonly menus: RailModel["menus"] }) {
	const { t } = useMessages(piMessages);
	const action = useAction();
	const [asked, setAsked] = useState(false);
	const levels = menus.levelsOf(row);
	const parent = menus.source.useFacts(levels.parent);
	// What the row itself allows is read once it is asked for.
	const own = menus.source.useFacts(asked ? levels.own : undefined);
	const menu = asked ? menus.menu(row, { own, parent, sessions: LOADING }) : LOADING;
	const answer = menu.kind === "ready" ? menu.end.find((item) => item.id === ARCHIVE) : undefined;
	useEffect(() => {
		if (menu.kind === "loading") return;
		setAsked(false);
		if (answer?.kind === "run") action.run((ctx) => answer.run(ctx));
	});
	if (parent.kind !== "ready" || parent.value.may.move === undefined) return null;
	return (
		<IconButton
			aria-label={`${t("archive")}: ${row.name}`}
			className={styles.away}
			data-studio-archive=""
			density="compact"
			disabled={asked || action.pending}
			hierarchy="tertiary"
			onClick={() => setAsked(true)}
			title={action.error ?? t("archive")}
		>
			<ArchiveIcon />
		</IconButton>
	);
}

/** The creatures awake in a folded place. */
function WhoIsInside({ place }: { readonly place: WorkspaceId }) {
	const inside = useAwake().filter((row) => row.parent === place);
	if (inside.length === 0) return null;
	return (
		<span className={styles.inside}>
			{inside.slice(0, 3).map((row) => (
				<CreatureTile id={row.row} key={row.row} mood={moodOf(row)} size={12} />
			))}
		</span>
	);
}

const start = (place: WorkspaceId) => navigate(startPath(place));

/** Whether the page is where a session begins, in no project: New's own screen. */
function useAtStart(): boolean {
	const page = usePageView();
	if (page.kind !== "app" || page.app.id !== CodingApp) return false;
	const [piece] = page.piece;
	return piece === NEW ? page.piece[1] === page.path[0]?.workspace : piece === undefined && page.focus === null;
}

/** What New's menu offers: a kind Pi recommends here, or all there is (`undefined`). */
type Makes = { readonly kind: KindName | undefined; readonly title: string; readonly Icon: ComponentType };

/** The kinds any plugin has Pi recommend at the list's root, those the person may make: as Pi's own New lists them. */
function useMakes(facts: LevelFacts | undefined): readonly Makes[] {
	const { t } = useMessages(piMessages);
	const recommended = useRegistry(Recommended);
	const names = useNames();
	const iconOf = useKindIcon();
	const kinds = new Set<KindName>();
	for (const { app, kinds: these } of facts === undefined ? [] : (recommended?.get(facts.kind) ?? []))
		if (app === undefined || app === CodingApp)
			// A session has the row itself.
			for (const { name } of these)
				if (name !== SessionWorkspace.name && facts?.makes.includes(name)) kinds.add(name);
	const titleOf = (kind: KindName) => (kind === Project.name ? t("newProject") : t("newKind", names.kind(kind)));
	return [
		...[...kinds].map((kind) => ({ kind, title: titleOf(kind), Icon: iconOf(kind) })),
		{ kind: undefined, title: t("newAny"), Icon: AddIcon },
	];
}

/** New session, the first row of the list and drawn as one, with what else can be made behind its dots. */
function New({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(piMessages);
	const [adding, setAdding] = useState<{ readonly kind: KindName | undefined }>();
	const atStart = useAtStart();
	const answer = model.source.useFacts(model.root);
	const facts = answer.kind === "ready" ? answer.value : undefined;
	const instead = useMemo(() => new Map([[SessionWorkspace.name, start]]), []);
	const makes = useMakes(facts);
	const narrow = useNarrowViewport();
	if (!model.offersAny(facts)) return null;
	const sessions = facts?.makes.includes(SessionWorkspace.name) === true;
	const More = narrow ? MoreSheet : MoreMenu;
	return (
		<div className={styles.new} data-in-use={atStart ? "" : undefined} data-studio-new="">
			<Button
				className={styles.newSession}
				data-coding-new=""
				hierarchy="tertiary"
				iconStart={<EmptyTile />}
				onClick={() => (sessions ? start(model.root) : setAdding({ kind: undefined }))}
			>
				<span data-coding-new-label="">{t("newSession")}</span>
			</Button>
			<More makes={makes} onChoose={setAdding} />
			{adding === undefined ? null : (
				<AddThing
					instead={instead}
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					opens
					start={adding.kind === undefined ? undefined : { kind: adding.kind }}
					workspace={model.root}
				/>
			)}
		</div>
	);
}

type MoreProps = { readonly makes: readonly Makes[]; readonly onChoose: (made: Makes) => void };

/** The dots at New's end. */
function MoreButton(props: Partial<ComponentProps<typeof IconButton>>) {
	const { t } = useMessages(piMessages);
	return (
		<IconButton
			{...props}
			aria-label={t("newMore")}
			className={styles.newMore}
			data-coding-new-more=""
			density="compact"
			hierarchy="tertiary"
		>
			<MoreHorizIcon />
		</IconButton>
	);
}

function MoreMenu({ makes, onChoose }: MoreProps) {
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger render={<MoreButton />} />
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={6}>
					<Menu.Popup data-coding-new-menu="">
						{makes.map((made) => (
							<Menu.Item
								closeOnClick
								data-coding-new-entry={made.kind ?? "any"}
								icon={<made.Icon />}
								key={made.kind ?? "any"}
								onClick={() => onChoose(made)}
							>
								{made.title}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** On a phone, a sheet as Pi's. What makes a thing opens once it has gone. */
function MoreSheet({ makes, onChoose }: MoreProps) {
	const { t } = useMessages(piMessages);
	const [open, setOpen] = useState(false);
	const chosen = useRef<Makes>(undefined);
	const ended = () => {
		setOpen(false);
		if (chosen.current !== undefined) onChoose(chosen.current);
		chosen.current = undefined;
	};
	return (
		<>
			<MoreButton onClick={() => setOpen(true)} />
			{open ? (
				<RowSheet data={{ "data-coding-new-menu": "" }} Icon={AddIcon} line={null} onClose={ended} title={t("new")}>
					{({ close }) => (
						<RowList>
							{makes.map((made) => (
								<ActionRow
									data={{ "data-coding-new-entry": made.kind ?? "any" }}
									Icon={made.Icon}
									key={made.kind ?? "any"}
									label={made.title}
									onChoose={() => {
										chosen.current = made;
										close();
									}}
									plain
								/>
							))}
						</RowList>
					)}
				</RowSheet>
			) : null}
		</>
	);
}
