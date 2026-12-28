// The Quota page: each subscription's limits as bars, OpenRouter's credit, the sign-ins and keys, a refresh.

import { Button, Field, Heading, Input, Meter, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	ConfirmPopover,
	ErrorLine,
	homePath,
	navigate,
	RowList,
	type ThingViewProps,
	TitleRow,
	thingPage,
	useAction,
	useHeld,
	useMessages,
	useThing,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { type ReactNode, type Ref, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { LoadingStatus, NotReady, PageColumn, Secondary } from "../shared/page.tsx";
import {
	type Account,
	BoardKind,
	type Connected,
	type OpenRouter,
	QuotaApp,
	QuotaHome,
	type Service,
} from "./contract.ts";
import { FLOWS } from "./flows.ts";
import { QuotaIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { quotaPlugin } from "./plugin.ts";

const READ = ["report", "openrouter"] as const;
const HOME_READ = ["board"] as const;
const NOTHING = [] as const;
/** A subscription's sign-in only: an API key has no quota. */
const OAUTH = ["oauth"] as const;
/** OpenRouter's keys are pasted: its sign-in in the browser makes a new key that nothing uses. */
const PASTED = ["api_key"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("title"),
		icon: QuotaIcon,
		// Not a row among the sidebar's things too: its button there leads to the page.
		views: [],
		configuration: true,
	});
	appView(self, { id: QuotaApp, title: messages.message("title"), icon: QuotaIcon, component: QuotaPage });
	homePart(self, { slot: "tile", part: quotaPlugin.id("tile"), component: QuotaTile });
	self.contribute(CodingRailSections, [
		{ slot: "header", part: quotaPlugin.id("rail"), order: 5, component: RailButton },
	]);
	self.contribute(Translations, messages.translations);
});

/** Three bars of different lengths. */
const BARS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[0, 1, "coral"],
		[0, 2, "coral"],
		[0, 3, "coral"],
		[2, 0, "yellow"],
		[2, 1, "yellow"],
		[4, 0, "blue"],
		[4, 1, "blue"],
		[4, 2, "blue"],
	],
};

/** The tile, for owners only (`QuotaHome` admits nobody else). */
function QuotaTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useHeld(QuotaHome, {}, HOME_READ).kind === "ready";
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: BARS, path: homePath([], QuotaApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

/** In the coding app's sidebar, for owners only. */
function RailButton() {
	const { t } = useMessages(messages);
	if (useHeld(QuotaHome, {}, NOTHING).kind !== "ready") return null;
	return (
		<Button
			data-quota-open
			hierarchy="tertiary"
			iconStart={<QuotaIcon />}
			onClick={() => navigate(homePath([], QuotaApp))}
			style={{ justifyContent: "start", width: "100%" }}
		>
			{t("title")}
		</Button>
	);
}

function QuotaPage() {
	const { t } = useMessages(messages);
	const home = useHeld(QuotaHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.board : "";
	const board = useThing(BoardKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof BoardKind>), READ);
	if (board.kind !== "ready") return <NotReady holds={[home, board]} loading={t("loading")} />;
	return <Board held={board.held} />;
}

type Held = ThingViewProps<typeof BoardKind, typeof READ>["held"];
type Attempt = Parameters<Parameters<typeof SignInForm>[0]["onDone"]>[0];

/** Numbers older than this are read again as the page opens. */
const STALE_MS = 60_000;

function Board({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const action = useAction(held);
	const { report, openrouter } = held.data;
	const refresh = () => action.run((ctx) => manage!.refresh(ctx));
	const onOpen = useEffectEvent(() => {
		const old = (at: number | undefined) => Date.now() - (at ?? 0) > STALE_MS;
		const subscriptions = [report.claude, report.copilot].some((a) => a.signedIn && old(a.checkedAt));
		const { apiKey, balanceKey, use, credit, refused } = openrouter;
		const router = (apiKey && old(use?.checkedAt)) || ((apiKey || balanceKey) && !refused && old(credit?.checkedAt));
		if (manage !== undefined && (subscriptions || router)) void refresh();
	});
	useEffect(() => onOpen(), []);
	return (
		<PageColumn>
			<TitleRow
				actions={
					<Button data-quota-refresh onClick={refresh} pending={action.pending}>
						{t("refresh")}
					</Button>
				}
				level={1}
				name={t("title")}
			/>
			<ErrorLine text={action.error} />
			{(["claude", "copilot"] as const).map((service) => (
				<Subscription
					account={report[service]}
					key={service}
					onSignIn={(attempt) => action.run((ctx) => manage!.signIn({ service, attempt }, ctx))}
					onSignOut={async (ctx) => {
						await manage!.signOut({ service }, ctx);
					}}
					reading={action.pending}
					service={service}
				/>
			))}
			<Router held={held} reading={action.pending} state={openrouter} />
		</PageColumn>
	);
}

const when = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		weekday: "short",
		hour: "numeric",
		minute: "2-digit",
		month: "short",
		day: "numeric",
	});

/** One service's part under its name, which takes the focus when what had it is removed. */
function Part({
	service,
	title,
	heading,
	children,
}: {
	readonly service: string;
	readonly title: string;
	readonly heading: Ref<HTMLDivElement>;
	readonly children: ReactNode;
}) {
	return (
		<section data-quota-service={service}>
			<Stack align="stretch" gap="small">
				<div ref={heading} tabIndex={-1}>
					<Heading level={2}>{title}</Heading>
				</div>
				{children}
			</Stack>
		</section>
	);
}

/** A share used, as a bar. */
function Bar({ name, used }: { readonly name: string; readonly used: number }) {
	return (
		<Meter.Root
			aria-label={name}
			semantic={used < 80 ? "neutral" : used < 95 ? "warning" : "negative"}
			value={Math.min(Math.max(used, 0), 100)}
		>
			<Meter.Track>
				<Meter.Indicator />
			</Meter.Track>
		</Meter.Root>
	);
}

/** Ends a sign-in, asked first. */
function End({
	name,
	act,
	title,
	text,
	onConfirm,
}: {
	readonly name: string;
	readonly act: string;
	readonly title: string;
	readonly text: string;
	readonly onConfirm: Parameters<typeof ConfirmPopover>[0]["onConfirm"];
}) {
	return (
		<ConfirmPopover
			act={act}
			data={{ "data-quota-ask": name }}
			onConfirm={onConfirm}
			text={text}
			title={title}
			trigger={
				<Button data-quota-end={name} hierarchy="tertiary">
					{act}
				</Button>
			}
		/>
	);
}

function Subscription({
	service,
	account,
	reading,
	onSignIn,
	onSignOut,
}: {
	readonly service: Service;
	readonly account: Account;
	readonly reading: boolean;
	readonly onSignIn: (attempt: Attempt) => void;
	readonly onSignOut: Parameters<typeof ConfirmPopover>[0]["onConfirm"];
}) {
	const { t } = useMessages(messages);
	const heading = useRef<HTMLDivElement>(null);
	const name = t(service);
	const unread = account.signedIn && account.checkedAt === 0 && account.problem === "";
	return (
		<Part heading={heading} service={service} title={account.plan === "" ? name : `${name} · ${account.plan}`}>
			{account.signedIn ? null : (
				<Stack align="start">
					<SignInResume value="started-here">
						<SignInForm
							flow={FLOWS[service]}
							methods={OAUTH}
							name={name}
							onDone={(attempt) => {
								heading.current?.focus();
								onSignIn(attempt);
							}}
						/>
					</SignInResume>
				</Stack>
			)}
			<LoadingStatus label={unread && reading ? t("reading") : undefined} />
			{account.limits.map((limit) => (
				<Stack align="stretch" gap="xSmall" key={limit.name}>
					<Stack direction="row" gap="small" style={{ justifyContent: "space-between" }}>
						<Text>{limit.name}</Text>
						<Text data-selectable>
							{limit.used === null ? t("unlimited") : t("used", Math.round(limit.used))}
							{limit.detail === "" ? "" : ` (${limit.detail})`}
						</Text>
					</Stack>
					{limit.used === null ? null : <Bar name={limit.name} used={limit.used} />}
					{limit.resetsAt === null ? null : <Secondary>{t("resets", when(limit.resetsAt))}</Secondary>}
				</Stack>
			))}
			{account.signedIn && account.checkedAt > 0 && account.limits.length === 0 ? (
				<Secondary>{t("noLimits")}</Secondary>
			) : null}
			<ErrorLine text={account.problem === "" ? undefined : t(account.problem)} />
			{account.signedIn ? (
				<Stack align="center" direction="row" gap="small" style={{ justifyContent: "space-between" }}>
					<Secondary>{account.checkedAt > 0 ? t("checked", when(account.checkedAt)) : ""}</Secondary>
					<End
						act={t("signOut")}
						name={service}
						onConfirm={async (ctx) => {
							await onSignOut(ctx);
							heading.current?.focus();
						}}
						text={t("signOutWhat")}
						title={t("signOutAsk", name)}
					/>
				</Stack>
			) : null}
		</Part>
	);
}

const REJECTED = {
	signInAgain: "keyRejected",
	unreachable: "keyUnreachable",
	unexpected: "keyUnexpected",
	taken: "keyTaken",
} as const;

/** Where a pasted key is added, with what to paste. */
function AddKey({
	held,
	label,
	onAdded,
}: {
	readonly held: Held;
	readonly label: string;
	readonly onAdded: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [answer, setAnswer] = useState<Connected>("");
	/** A new form for the next key: the last one's sign-in is used up. */
	const [tries, setTries] = useState(0);
	const add = async (attempt: Attempt) => {
		setAnswer("");
		const result = await action.run((ctx) => held.can.manage!.connectOpenRouter({ attempt }, ctx));
		setTries((count) => count + 1);
		if (result.kind !== "done") return;
		setAnswer(result.value);
		if (result.value === "") onAdded();
	};
	return (
		<Stack align="start" data-quota-add gap="xSmall">
			<SignInResume value="started-here">
				<SignInForm
					flow={FLOWS.openrouter}
					key={tries}
					label={label}
					methods={PASTED}
					name={t("openrouter")}
					onDone={add}
				/>
			</SignInResume>
			<LoadingStatus label={action.pending ? t("reading") : undefined} />
			<ErrorLine text={answer === "" ? action.error : t(REJECTED[answer])} />
		</Stack>
	);
}

/** US dollars, as the person's locale writes them. */
const dollars = (amount: number, locale: string | undefined) =>
	new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(amount);

const amountRow = (name: string, label: string, value: string, description?: ReactNode) => (
	<ValueRow
		data={{ "data-quota-row": name }}
		description={description}
		label={label}
		value={<span data-selectable>{value}</span>}
	/>
);

function Router({
	held,
	state,
	reading,
}: {
	readonly held: Held;
	readonly state: OpenRouter;
	readonly reading: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const heading = useRef<HTMLDivElement>(null);
	const { apiKey, balanceKey, use, useProblem, credit, creditProblem, refused, lowBelow } = state;
	const connected = apiKey || balanceKey;
	const money = (amount: number) => dollars(amount, locale);
	const added = () => heading.current?.focus();
	const times = [use?.checkedAt, credit?.checkedAt].filter((at) => at !== undefined);
	const problem = (found: OpenRouter["useProblem"], which: "api" | "balance") =>
		found === "" ? undefined : found === "signInAgain" ? t("keyNoLonger", which) : t(found);
	const useFailed = problem(useProblem, "api");
	const creditFailed = problem(creditProblem, balanceKey ? "balance" : "api");
	const warning =
		credit === null
			? undefined
			: credit.left <= 0
				? t("noCredit")
				: credit.left < lowBelow
					? t("low", money(lowBelow))
					: undefined;
	return (
		<Part heading={heading} service="openrouter" title={t("openrouter")}>
			<LoadingStatus label={connected && times.length === 0 && reading ? t("reading") : undefined} />
			{credit === null && use === null ? null : (
				<RowList>
					{credit === null
						? null
						: amountRow(
								"credit",
								t("creditLeft"),
								money(credit.left),
								warning === undefined ? undefined : (
									<span
										data-quota-low
										style={{
											color:
												credit.left <= 0
													? "var(--semantic-color-text-negative)"
													: "var(--semantic-color-text-warning)",
										}}
									>
										⚠ {warning}
									</span>
								),
							)}
					{credit === null || credit.grants === null
						? null
						: amountRow("grants", t("grants"), money(credit.grants), t("grantsNote"))}
					{use === null ? null : (
						<>
							{amountRow("today", t("today"), money(use.today))}
							{amountRow("week", t("week"), money(use.week))}
							{amountRow("month", t("month"), money(use.month))}
						</>
					)}
				</RowList>
			)}
			{use?.limit ? <KeyLimit limit={use.limit} /> : null}
			{refused ? <Secondary>{t(balanceKey ? "refusedBalance" : "refusedApi")}</Secondary> : null}
			<ErrorLine text={useFailed} />
			<ErrorLine text={creditFailed === useFailed ? undefined : creditFailed} />
			{connected ? <WarnBelow held={held} lowBelow={lowBelow} /> : null}
			{connected && !apiKey ? <Secondary>{t("apiKeyHint")}</Secondary> : null}
			{!apiKey || (refused && !balanceKey) ? (
				<>
					{!connected || (refused && !balanceKey) ? (
						<Secondary>
							{t("keyHint")} {t("keyWarning")}{" "}
							<a href="https://openrouter.ai/settings/management-keys" rel="noreferrer" target="_blank">
								{t("keysPage")}
							</a>
						</Secondary>
					) : null}
					<AddKey
						held={held}
						label={t(!connected ? "addKey" : apiKey ? "addBalanceKey" : "addApiKey")}
						onAdded={added}
					/>
				</>
			) : null}
			{connected ? (
				<Stack align="center" direction="row" gap="small" style={{ justifyContent: "space-between" }}>
					<Secondary>{times.length === 0 ? "" : t("checked", when(Math.min(...times)))}</Secondary>
					<End
						act={t("disconnect")}
						name="openrouter"
						onConfirm={async (ctx) => {
							await held.can.manage!.disconnectOpenRouter({}, ctx);
							added();
						}}
						text={t("disconnectWhat")}
						title={t("disconnectAsk")}
					/>
				</Stack>
			) : null}
		</Part>
	);
}

function KeyLimit({ limit }: { readonly limit: NonNullable<NonNullable<OpenRouter["use"]>["limit"]> }) {
	const { t, locale } = useMessages(messages);
	const used = limit.amount > 0 ? (limit.used / limit.amount) * 100 : 100;
	return (
		<Stack align="stretch" data-quota-limit gap="xSmall">
			<Stack direction="row" gap="small" style={{ justifyContent: "space-between" }}>
				<Text>{t("keyLimit")}</Text>
				<Text data-selectable>
					{t("ofLimit", dollars(limit.used, locale), dollars(limit.amount, locale), Math.round(used))}
				</Text>
			</Stack>
			<Bar name={t("keyLimit")} used={used} />
			{limit.resetsAt === null ? null : <Secondary>{t("resets", when(limit.resetsAt))}</Secondary>}
		</Stack>
	);
}

/** The amount the warning starts at. What a person typed stays when it is saved elsewhere meanwhile. */
function WarnBelow({ held, lowBelow }: { readonly held: Held; readonly lowBelow: number }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	/** What is typed and what was saved as typing began; `null`: nothing typed. */
	const [draft, setDraft] = useState<{ readonly text: string; readonly from: number } | null>(null);
	const amount = draft === null || draft.text.trim() === "" ? Number.NaN : Number(draft.text);
	const valid = amount >= 0 && amount <= 1_000_000;
	const save = async () => {
		if (!valid) return;
		const result = await action.run((ctx) => held.can.manage!.setLowCredit({ dollars: amount }, ctx));
		if (result.kind === "done") setDraft(null);
	};
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<Stack align="start" gap="xSmall">
				<Field.Root>
					<Field.Label>{t("warnBelow")}</Field.Label>
					<Input
						data-quota-low-below
						inputMode="decimal"
						onChange={(event) => setDraft({ text: event.target.value, from: draft?.from ?? lowBelow })}
						value={draft?.text ?? String(lowBelow)}
					/>
				</Field.Root>
				{draft !== null && draft.from !== lowBelow ? <Secondary>{t("savedElsewhere", lowBelow)}</Secondary> : null}
				{draft === null ? null : (
					<Stack direction="row" gap="small">
						<Button data-quota-low-save disabled={!valid} pending={action.pending} type="submit">
							{t("save")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setDraft(null)} type="button">
							{t("discard")}
						</Button>
					</Stack>
				)}
				<ErrorLine text={action.error} />
			</Stack>
		</form>
	);
}
