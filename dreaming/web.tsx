// The Dreaming page: its settings, a run or a preview by hand, and what the last nights did and cost. And the morning's
// line in the Inbox.

import { Button, ButtonLink, Field, Fieldset, Heading, Input, Link, Stack, Tabs } from "@earendil-works/elanor-react";
import {
	compareNames,
	defineFacet,
	type IdOf,
	PI_WORKSPACE,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	appView,
	CheckRow,
	ErrorLine,
	homePath,
	navigate,
	type RequestFormProps,
	RowList,
	requestForm,
	SwitchRow,
	type ThingViewProps,
	TitleRow,
	thingPage,
	useAction,
	useHeld,
	useMessages,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type CSSProperties, type ReactNode, useLayoutEffect, useState } from "react";
import { IdeasApp } from "../ideas/contract.ts";
import { LIST, NotReady, PageColumn, READING, SELECTABLE, Secondary } from "../shared/page.tsx";
import {
	type Board,
	DreamingApp,
	DreamingHome,
	DreamingKind,
	LIMIT_MAX,
	type Preview,
	type ReviewInput,
	ReviewRequest,
	type Settings,
} from "./contract.ts";
import { DreamingIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { Dropped, Spent, when } from "./parts.tsx";
import { dreamingPlugin } from "./plugin.ts";
import { ReviewSettings, Reviews } from "./reviews.tsx";
import { TABS, type Tab, tabRoute } from "./tabs.ts";

const READ = ["settings", "board"] as const;
const HOME_READ = ["thing"] as const;
const NOTHING = [] as const;
const FOLD: CSSProperties = {
	font: "var(--semantic-typography-ui-primary)",
	fontWeight: "var(--semantic-font-weight-ui-emphasis)",
};
const FOLDED: CSSProperties = { paddingBlockStart: "var(--semantic-dimension-space-gap-small)" };
const CHILDREN = ["children"] as const;
const INFO = ["info"] as const;
/** A session is no place for sessions. */
const SESSION = "pi.sessions.session";

export default defineFacet((_host, self) => {
	thingPage(self, DreamingKind, {
		title: messages.message("title"),
		icon: DreamingIcon,
		views: [],
		configuration: true,
	});
	appView(self, {
		id: DreamingApp,
		title: messages.message("title"),
		icon: DreamingIcon,
		component: DreamingPage,
		route: tabRoute,
	});
	homePart(self, { slot: "tile", part: dreamingPlugin.id("tile"), component: DreamingTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: dreamingPlugin.id("rail"), order: 5, component: RailButton },
	]);
	requestForm(self, ReviewRequest, ReviewForm);
	self.contribute(Translations, messages.translations);
});

/** A crescent moon. */
const MOON: PixelGlyph = {
	columns: 5,
	cells: [
		[1, 0, "yellow"],
		[2, 0, "yellow"],
		[0, 1, "yellow"],
		[1, 1, "yellow"],
		[0, 2, "yellow"],
		[1, 2, "yellow"],
		[0, 3, "yellow"],
		[1, 3, "yellow"],
		[2, 3, "yellow"],
		[1, 4, "yellow"],
		[2, 4, "yellow"],
		[3, 4, "yellow"],
		[4, 1, "blue"],
		[3, 2, "coral"],
	],
};

/** Whether the reader is an owner: `DreamingHome` admits nobody else. */
const useOwner = () => useHeld(DreamingHome, {}, NOTHING).kind === "ready";

function DreamingTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: MOON, path: homePath([], DreamingApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

function RailButton() {
	const { t } = useMessages(messages);
	if (!useOwner()) return null;
	return (
		<Button
			data-dreaming-open
			hierarchy="tertiary"
			iconStart={<DreamingIcon />}
			onClick={() => navigate(homePath([], DreamingApp))}
			style={{ justifyContent: "start", width: "100%" }}
		>
			{t("title")}
		</Button>
	);
}

function ReviewForm({ input, canAnswer, pending, answer }: RequestFormProps<ReviewInput, { done: boolean }>) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-dreaming-request gap="small">
			{input.count === 0 ? null : <div>{t("waiting", input.count)}</div>}
			{input.ideas === 0 ? null : <div>{t("ideasWaiting", input.ideas)}</div>}
			<Stack direction="row" gap="small" wrap="wrap">
				{input.count === 0 ? null : (
					<ButtonLink href={input.url} rel="noreferrer" target="_blank">
						{t("open")}
					</ButtonLink>
				)}
				{input.ideas === 0 ? null : (
					<Button data-dreaming-open-ideas hierarchy="secondary" onClick={() => navigate(homePath([], IdeasApp))}>
						{t("openIdeas")}
					</Button>
				)}
				<Button
					data-dreaming-done
					disabled={!canAnswer}
					hierarchy="tertiary"
					onClick={() => void answer({ done: true })}
					pending={pending}
				>
					{t("done")}
				</Button>
			</Stack>
		</Stack>
	);
}

type Held = ThingViewProps<typeof DreamingKind, typeof READ>["held"];

function DreamingPage({ route }: AppProps<Tab | undefined>) {
	const { t } = useMessages(messages);
	const home = useHeld(DreamingHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const thing = useThing(DreamingKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof DreamingKind>), READ);
	if (thing.kind !== "ready") return <NotReady holds={[home, thing]} loading={t("loading")} />;
	return <Dreaming held={thing.held} route={route} />;
}

type TabRoute = AppProps<Tab | undefined>["route"];

function Dreaming({ held, route }: { readonly held: Held; readonly route: TabRoute }) {
	const { t } = useMessages(messages);
	const { settings, board } = held.data;
	// Chosen once: saving the first model doesn't take the person away from the settings.
	const [start] = useState<Tab>(settings.model === null ? "settings" : "memory");
	const tabs = TABS.filter((tab) => tab !== "ideas" || board.hasIdeas);
	const open = tabs.find((tab) => tab === route.value) ?? start;
	return (
		<PageColumn>
			<TitleRow level={1} name={t("title")} />
			<Tabs.Root onValueChange={(tab: Tab) => route.go(tab)} value={open}>
				<Stack align="stretch" gap="large">
					<Tabs.List aria-label={t("title")}>
						{tabs.map((tab) => (
							<Tabs.Tab data-dreaming-tab={tab} key={tab} value={tab}>
								{t(tab)}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
					<Tabs.Panel value="memory">
						<MemoryRuns held={held} />
					</Tabs.Panel>
					{board.hasIdeas ? (
						<Tabs.Panel value="ideas">
							<Reviews held={held} />
						</Tabs.Panel>
					) : null}
					{/* Kept while another tab is open, with what was typed. */}
					<Tabs.Panel keepMounted value="settings">
						<SettingsForm held={held} />
					</Tabs.Panel>
				</Stack>
			</Tabs.Root>
		</PageColumn>
	);
}

/** A night or a preview by hand, and what the last ones found. */
function MemoryRuns({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const { settings, board } = held.data;
	const running = useAction(held);
	const manage = held.can.manage;
	const busy = board.running !== "" || board.requested !== "";
	const now = board.running || board.requested;
	const ready = settings.model !== null && settings.mementoUrl !== "" && settings.tokenFile !== "";
	const run = (preview: boolean) =>
		manage === undefined ? undefined : void running.run((ctx) => manage.run({ preview }, ctx));
	return (
		<Stack align="stretch" gap="xLarge">
			<Secondary>{t("about")}</Secondary>
			<Stack align="stretch" data-dreaming-runs gap="small">
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-dreaming-run disabled={!ready || busy} hierarchy="secondary" onClick={() => run(false)}>
						{t("run")}
					</Button>
					<Button data-dreaming-preview disabled={!ready || busy} hierarchy="tertiary" onClick={() => run(true)}>
						{t("preview")}
					</Button>
				</Stack>
				<output>
					<Secondary>
						{now === "night" ? t("running") : now === "preview" ? t("previewing") : t("queued", board.queued)}
					</Secondary>
				</output>
				<Secondary>{ready ? t("runHint") : t("notReady")}</Secondary>
				<ErrorLine text={running.error} />
			</Stack>
			{board.preview === null ? null : <Previewed preview={board.preview} />}
			<Nights editor={editorOf(settings)} nights={board.nights} />
		</Stack>
	);
}

function editorOf({ editorUrl, mementoUrl }: Settings): string {
	const base = editorUrl || (URL.canParse(mementoUrl) ? new URL(mementoUrl).origin : "");
	return base === "" ? "" : `${base.replace(/\/+$/, "")}/editor/proposals`;
}

const same = (a: Settings, b: Settings) => JSON.stringify(a) === JSON.stringify(b);
const plain = (settings: Settings): Settings => ({
	...settings,
	places: [...settings.places],
	review: { ...settings.review, repos: [...settings.review.repos] },
});

function SettingsForm({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const saved = held.data.settings;
	const manage = held.can.manage;
	const saving = useAction(held);
	const pi = usePi();
	const models = useSessionModels(pi, "new");
	/** What is being edited and what it began from; `undefined`: the saved settings as they are. */
	const [editing, setEditing] = useState<{ readonly from: Settings; readonly draft: Settings }>();
	const draft = editing?.draft ?? saved;
	const [typedLimit, setLimit] = useState<string>();
	/** Not set up when the page opened. */
	const [fresh] = useState(saved.model === null || saved.mementoUrl === "" || saved.tokenFile === "");
	const limit = typedLimit ?? String(draft.limit);
	const type = (change: Partial<Settings>) =>
		setEditing({ from: editing?.from ?? plain(saved), draft: { ...plain(draft), ...change } });
	const save = async () => {
		if (manage === undefined || editing === undefined) return;
		const result = await saving.run((ctx) => manage.configure(editing.draft, ctx));
		if (result.kind !== "done") return;
		setEditing(undefined);
		setLimit(undefined);
	};
	const field = (key: "time" | "tellAt" | "mementoUrl" | "tokenFile" | "editorUrl", label: string, hint?: string) => (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			<Input
				data-dreaming-field={key}
				onValueChange={(value: string) => type({ [key]: value })}
				value={draft[key]}
			/>
			{hint === undefined ? null : <Secondary>{hint}</Secondary>}
		</Field.Root>
	);
	return (
		<Stack align="stretch" data-dreaming-settings gap="xLarge">
			<Stack align="stretch" gap="medium">
				<RowList>
					<ModelPicker
						models={models.kind === "ready" ? models.rows : undefined}
						onChange={(model) => type({ model })}
						value={draft.model}
						variant="rows"
					/>
				</RowList>
				{draft.model === null ? <Secondary>{t("noModel")}</Secondary> : null}
				{field("time", t("time"), t("timeHint"))}
				{field("tellAt", t("tellAt"))}
			</Stack>
			<Stack align="stretch" gap="medium">
				<Heading level={2}>{t("memory")}</Heading>
				<RowList>
					<SwitchRow
						checked={draft.on}
						data={{ "data-dreaming-on": "" }}
						description={t("onHint")}
						label={t("on")}
						onChange={(on) => type({ on })}
					/>
				</RowList>
				<Field.Root>
					<Field.Label>{t("limit")}</Field.Label>
					<Input
						data-dreaming-field="limit"
						inputMode="numeric"
						onValueChange={(value: string) => {
							setLimit(value);
							const next = Math.round(Number(value));
							if (next >= 1 && next <= LIMIT_MAX) type({ limit: next });
						}}
						value={limit}
					/>
				</Field.Root>
				<Fieldset.Root>
					<Fieldset.Legend>{t("places")}</Fieldset.Legend>
					<Stack align="stretch" gap="small">
						<Secondary>{t("placesHint")}</Secondary>
						<div style={LIST}>
							<Places onChange={(places) => type({ places })} picked={draft.places} />
						</div>
					</Stack>
				</Fieldset.Root>
				<Fold mark="memento" name={t("memento")} open={fresh}>
					{field("mementoUrl", t("mementoUrl"))}
					{field("tokenFile", t("tokenFile"))}
					{field("editorUrl", t("editorUrl"), t("editorHint"))}
				</Fold>
			</Stack>
			{held.data.board.hasIdeas ? (
				<ReviewSettings onChange={(review) => type({ review })} review={draft.review} />
			) : null}
			<Stack align="stretch" gap="small">
				{editing !== undefined && !same(editing.from, saved) ? (
					<output>
						<Secondary>{t("changed")}</Secondary>
					</output>
				) : null}
				<ErrorLine text={saving.error} />
				<Stack direction="row" gap="small" wrap="wrap">
					<Button
						data-dreaming-save
						disabled={editing === undefined || same(editing.draft, saved)}
						onClick={save}
						pending={saving.pending}
					>
						{t("save")}
					</Button>
					{editing === undefined ? null : (
						<Button
							hierarchy="tertiary"
							onClick={() => {
								setEditing(undefined);
								setLimit(undefined);
							}}
						>
							{t("discard")}
						</Button>
					)}
				</Stack>
			</Stack>
			<Fold mark="leaves" name={t("leaves")} open={fresh}>
				<Secondary>{t("leavesText")}</Secondary>
			</Fold>
		</Stack>
	);
}

/** What is read or set once, folded away after that. */
function Fold({
	name,
	mark,
	open,
	children,
}: {
	readonly name: string;
	readonly mark: string;
	/** Whether it begins unfolded. */
	readonly open: boolean;
	readonly children: ReactNode;
}) {
	return (
		<details data-dreaming-fold={mark} open={open}>
			<summary style={FOLD}>{name}</summary>
			<Stack align="stretch" gap="medium" style={FOLDED}>
				{children}
			</Stack>
		</details>
	);
}

type PlacesProps = { readonly picked: readonly string[]; readonly onChange: (picked: string[]) => void };

/** Pi's own id, which sessions right in it name as their place; `undefined` until it is known. */
function usePi(): WorkspaceId | undefined {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	return hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
}

/** Pi and every place below it, each with its own tick. */
function Places(props: PlacesProps) {
	const pi = usePi();
	if (pi === undefined) return null;
	return (
		<RowList>
			<Place id={pi} name="Pi" path="" {...props} />
		</RowList>
	);
}

function Place({
	id,
	name,
	path,
	picked,
	onChange,
}: PlacesProps & { readonly id: WorkspaceId; readonly name: string; readonly path: string }) {
	const hold = useWorkspace(id, CHILDREN);
	const rows = hold.kind === "ready" ? [...hold.held.data.children.rows].sort(compareNames) : [];
	const below = path === "" ? name : `${path} / ${name}`;
	return (
		<>
			<CheckRow
				checked={picked.includes(id)}
				data={{ "data-dreaming-place": name }}
				description={path === "" ? undefined : path}
				label={name}
				onChange={(on) => onChange(on ? [...picked, id] : picked.filter((each) => each !== id))}
			/>
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			{rows
				.filter((row) => row.kind !== SESSION)
				.map((row) => (
					<Place
						id={row.workspace}
						key={row.workspace}
						name={row.presence.kind === "present" ? row.name : "…"}
						onChange={onChange}
						path={below}
						picked={picked}
					/>
				))}
		</>
	);
}

/** What the model picked out, so that a preview proposing nothing says why. */
function Found({ preview: { found, messages: read } }: { readonly preview: Preview }) {
	const { t } = useMessages(messages);
	if (read === 0) return <Secondary>{t("previewEmpty")}</Secondary>;
	if (found === undefined) return null;
	if (found.length === 0) return <Secondary>{t("foundNone", read)}</Secondary>;
	return (
		<div data-dreaming-found>
			<Secondary>{t("found", found.length)}</Secondary>
			<ul data-selectable style={READING}>
				{found.map((fact, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a finished preview's list never changes.
					<li key={at}>{fact}</li>
				))}
			</ul>
		</div>
	);
}

function Previewed({ preview }: { readonly preview: Preview }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-dreaming-previewed gap="small" style={SELECTABLE}>
			<Heading level={2}>{t("previewTitle")}</Heading>
			<Secondary>{when(preview.at)}</Secondary>
			<ErrorLine text={preview.error || undefined} />
			{preview.error === "" ? <Found preview={preview} /> : null}
			{preview.error === "" && preview.changes.length === 0 ? <Secondary>{t("previewNone")}</Secondary> : null}
			{preview.changes.map((change) => (
				<Stack align="stretch" gap="xSmall" key={change.path}>
					<Heading level={3}>
						{change.kind === "create" ? t("newPage") : t("changePage")}: {change.path}
					</Heading>
					<Secondary>
						{change.from} {change.reason}
					</Secondary>
					<div data-selectable style={READING}>
						{change.body}
					</div>
				</Stack>
			))}
			<Dropped dropped={preview.dropped} open />
			<Spent usage={preview.usage} />
		</Stack>
	);
}

function Nights({ nights, editor }: { readonly nights: Board["nights"]; readonly editor: string }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" data-dreaming-nights gap="medium" style={SELECTABLE}>
			<Heading level={2}>{t("nights")}</Heading>
			{nights.length === 0 ? <Secondary>{t("noNights")}</Secondary> : null}
			{nights.map((night) => (
				<Stack align="stretch" data-dreaming-night={night.outcome} gap="xSmall" key={night.at}>
					<div>
						<strong>{when(night.at)}</strong>{" "}
						{night.outcome === "failed"
							? t("failed")
							: night.outcome === "nothing"
								? t("nothing")
								: t("proposed", night.proposals.length)}
					</div>
					<ErrorLine text={night.error || undefined} />
					{night.outcome === "nothing" ? null : <Secondary>{t("read", night.messages, night.facts)}</Secondary>}
					{night.proposals.map((proposal) => (
						<div key={proposal.path} style={READING}>
							{editor === "" || proposal.id === "" ? (
								proposal.title
							) : (
								<Link href={`${editor}#id=${encodeURIComponent(proposal.id)}`} rel="noreferrer" target="_blank">
									{proposal.title}
								</Link>
							)}{" "}
							<Secondary>
								{proposal.path} · {proposal.status}
							</Secondary>
						</div>
					))}
					<Dropped dropped={night.dropped} />
					{night.outcome === "nothing" ? null : <Spent usage={night.usage} />}
				</Stack>
			))}
		</Stack>
	);
}
