// The Quota page: each service's limits as bars, its sign-in, a refresh.

import { Button, Meter, Text } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	ErrorLine,
	homePath,
	navigate,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useEffect, useEffectEvent, useLayoutEffect } from "react";
import { type Account, BoardKind, QuotaApp, QuotaHome, type Service } from "./contract.ts";
import { FLOWS } from "./flows.ts";
import { QuotaIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { quotaPlugin } from "./plugin.ts";

const READ = ["report"] as const;
const HOME_READ = ["board"] as const;
const NOTHING = [] as const;
/** A subscription's sign-in only: an API key has no quota. */
const OAUTH = ["oauth"] as const;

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
	const home = useHeld(QuotaHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.board : "";
	const board = useThing(BoardKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof BoardKind>), READ);
	if (board.kind !== "ready") {
		const error = board.kind === "failed" ? board.error : home.kind === "failed" ? home.error : undefined;
		return <ErrorLine text={error} />;
	}
	return <Board held={board.held} />;
}

/** Numbers older than this are read again as the page opens. */
const STALE_MS = 60_000;

function Board({ held }: { held: ThingViewProps<typeof BoardKind, typeof READ>["held"] }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const action = useAction(held);
	const { report } = held.data;
	const refresh = () => action.run((ctx) => manage!.refresh(ctx));
	const onOpen = useEffectEvent(() => {
		const old = [report.claude, report.copilot].some((a) => a.signedIn && Date.now() - a.checkedAt > STALE_MS);
		if (manage !== undefined && old) void refresh();
	});
	useEffect(() => onOpen(), []);
	return (
		<div style={{ maxWidth: "32rem", width: "100%", margin: "0 auto", padding: "1rem", overflowY: "auto" }}>
			<div style={{ display: "flex", flexDirection: "column", gap: "2rem" }}>
				{(["claude", "copilot"] as const).map((service) => (
					<Section
						account={report[service]}
						key={service}
						onSignIn={(attempt) => action.run((ctx) => manage!.signIn({ service, attempt }, ctx))}
						onSignOut={() => action.run((ctx) => manage!.signOut({ service }, ctx))}
						service={service}
					/>
				))}
				<Button data-quota-refresh style={{ alignSelf: "start" }} onClick={refresh} pending={action.pending}>
					{t("refresh")}
				</Button>
				<ErrorLine text={action.error} />
			</div>
		</div>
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

function Section({
	service,
	account,
	onSignIn,
	onSignOut,
}: {
	service: Service;
	account: Account;
	onSignIn: (attempt: Parameters<Parameters<typeof SignInForm>[0]["onDone"]>[0]) => void;
	onSignOut: () => void;
}) {
	const { t } = useMessages(messages);
	const name = t(service);
	return (
		<section data-quota-service={service}>
			<div style={{ display: "flex", flexDirection: "column", alignItems: "start", gap: "0.75rem" }}>
				<h2>{account.plan === "" ? name : `${name} · ${account.plan}`}</h2>
				{account.signedIn ? null : (
					<SignInForm flow={FLOWS[service]} methods={OAUTH} name={name} onDone={onSignIn} />
				)}
				{account.limits.map((limit) => (
					<div key={limit.name} style={{ alignSelf: "stretch" }}>
						<div style={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
							<Text>{limit.name}</Text>
							<Text>
								{limit.used === null ? t("unlimited") : t("used", Math.round(limit.used))}
								{limit.detail === "" ? "" : ` (${limit.detail})`}
							</Text>
						</div>
						{limit.used === null ? null : (
							<Meter.Root
								aria-label={limit.name}
								semantic={limit.used < 80 ? "neutral" : limit.used < 95 ? "warning" : "negative"}
								value={Math.min(Math.max(limit.used, 0), 100)}
							>
								<Meter.Track>
									<Meter.Indicator />
								</Meter.Track>
							</Meter.Root>
						)}
						{limit.resetsAt === null ? null : <Text>{t("resets", when(limit.resetsAt))}</Text>}
					</div>
				))}
				{account.signedIn && account.checkedAt > 0 && account.limits.length === 0 ? (
					<Text>{t("noLimits")}</Text>
				) : null}
				{account.problem === "" ? null : <ErrorLine text={t(account.problem)} />}
				{account.signedIn ? (
					<>
						{account.checkedAt > 0 ? <Text>{t("checked", when(account.checkedAt))}</Text> : null}
						<Button hierarchy="tertiary" onClick={onSignOut}>
							{t("signOut")}
						</Button>
					</>
				) : null}
			</div>
		</section>
	);
}
