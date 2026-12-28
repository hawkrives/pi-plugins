// The Alerts page: this device connected, a test, what to send, and what was sent. And in a session's composer, an empty
// part that says the owner is looking at it.

import { Button, Field, Heading, Input, Stack } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CheckRow,
	ErrorLine,
	homePath,
	RowList,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { NotReady, PageColumn, Secondary } from "../shared/page.tsx";
import { Alerts, AlertsApp, type Sent, type Settings, type View } from "./contract.ts";
import { AlertsIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { alertsPlugin } from "./plugin.ts";
import { PUSH_SCOPE, PUSH_WORKER_PATH } from "./push-worker.ts";

const READ = ["view"] as const;
const NOTHING = [] as const;

export default defineFacet((_host, self) => {
	appView(self, { id: AlertsApp, title: messages.message("title"), icon: AlertsIcon, component: AlertsPage });
	homePart(self, { slot: "tile", part: alertsPlugin.id("tile"), component: AlertsTile });
	// In the composer, under its frame: a session shows it at every width, and a phone hides none of that row.
	composerPart(self, { slot: "below", part: alertsPlugin.id("looking"), component: Looking });
	self.contribute(Translations, messages.translations);
});

const BELL: PixelGlyph = {
	columns: 5,
	cells: [
		[2, 0, "coral"],
		[1, 1, "coral"],
		[2, 1, "coral"],
		[3, 1, "coral"],
		[1, 2, "coral"],
		[2, 2, "coral"],
		[3, 2, "coral"],
		[0, 3, "yellow"],
		[1, 3, "yellow"],
		[2, 3, "yellow"],
		[3, 3, "yellow"],
		[4, 3, "yellow"],
		[2, 4, "blue"],
	],
};

/** The tile, for owners only (`Alerts` admits nobody else). */
function AlertsTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const owner = useHeld(Alerts, {}, NOTHING).kind === "ready";
	const title = t("title");
	useLayoutEffect(() => {
		onTile(owner ? { title, glyph: BELL, path: homePath([], AlertsApp) } : null);
	}, [onTile, owner, title]);
	return null;
}

/** A page is looked at while it shows and was touched this lately. */
const TOUCHED_WITHIN = 120_000;
const SAY_EVERY = 15_000;

function Looking({ where }: ComposerButtonProps) {
	return where.session === undefined ? null : <Watching key={where.session} session={where.session} />;
}

/** Says, while the page shows `session` and is in use, that its owner is looking. */
function Watching({ session }: { readonly session: SessionId }) {
	const hold = useHeld(Alerts, {}, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [touched] = useState(() => ({ at: Date.now() }));
	const say = useEffectEvent(() => {
		if (held === undefined || document.visibilityState !== "visible") return;
		if (Date.now() - touched.at > TOUCHED_WITHIN) return;
		void overlap((ctx) => held.plain.looking({ session }, ctx));
	});
	const ready = held !== undefined;
	useEffect(() => {
		if (!ready) return;
		const touch = () => {
			const away = Date.now() - touched.at > TOUCHED_WITHIN;
			touched.at = Date.now();
			if (away) say();
		};
		const shown = () => {
			if (document.visibilityState === "visible") touch();
			say();
		};
		const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
		for (const event of events) window.addEventListener(event, touch, { capture: true, passive: true });
		document.addEventListener("visibilitychange", shown);
		say();
		const timer = setInterval(() => say(), SAY_EVERY);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", shown);
			for (const event of events) window.removeEventListener(event, touch, { capture: true });
		};
	}, [ready, touched]);
	return null;
}

function AlertsPage() {
	const { t } = useMessages(messages);
	const hold = useHeld(Alerts, {}, READ);
	const view = hold.kind === "ready" ? hold.held.data.view : undefined;
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const devices = useRef<HTMLDivElement>(null);
	if (held === undefined || view === undefined) return <NotReady holds={[hold]} loading={t("loading")} />;
	return (
		<PageColumn>
			<ThisDevice connect={(device) => action.run((ctx) => held.plain.connect(device, ctx))} view={view} />
			<Stack align="stretch" gap="small">
				<div ref={devices} tabIndex={-1}>
					<Heading level={2}>{t("devices")}</Heading>
				</div>
				{view.phones.length === 0 ? <Secondary>{t("noDevices")}</Secondary> : null}
				<RowList>
					{view.phones.map((phone) => (
						<ValueRow
							data={{ "data-alerts-device": phone.label }}
							description={t("added", when(phone.addedAt))}
							key={phone.id}
							label={phone.label}
							onChoose={async () => {
								const done = await action.run((ctx) => held.plain.remove({ phone: phone.id }, ctx));
								// Its row is gone: the focus goes to the list's name.
								if (done.kind === "done") devices.current?.focus();
							}}
							value={t("remove")}
						/>
					))}
				</RowList>
				<Button
					data-alerts-test
					disabled={view.phones.length === 0}
					onClick={() => action.run((ctx) => held.plain.test(ctx))}
					pending={action.pending}
					style={{ alignSelf: "start" }}
				>
					{t("test")}
				</Button>
				<ErrorLine text={action.error} />
			</Stack>
			<What save={(settings) => action.run((ctx) => held.plain.configure(settings, ctx))} settings={view.settings} />
			<Recent log={view.log} />
		</PageColumn>
	);
}

const when = (at: number) =>
	new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What the list of devices calls this one. */
function deviceName(): string {
	const found = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(navigator.userAgent)?.[0];
	return found === "Macintosh" ? "Mac" : (found ?? "Browser");
}

/** The push worker's registration, once it runs. */
async function pushWorker(): Promise<ServiceWorkerRegistration> {
	const registration = await navigator.serviceWorker.register(PUSH_WORKER_PATH);
	const coming = registration.installing ?? registration.waiting;
	if (!registration.active && coming) {
		await new Promise<void>((resolve) => {
			coming.addEventListener("statechange", () => {
				if (coming.state === "activated") resolve();
			});
		});
	}
	return registration;
}

const sha256 = async (text: string) =>
	Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");

type Device = { endpoint: string; p256dh: string; auth: string; origin: string; label: string };

function ThisDevice({ view, connect }: { view: View; connect: (device: Device) => Promise<unknown> }) {
	const { t } = useMessages(messages);
	const supported = "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
	const [endpoint, setEndpoint] = useState("");
	const [error, setError] = useState<string>();
	const [pending, setPending] = useState(false);
	const connected = view.phones.some((phone) => phone.endpoint === endpoint);
	// The worker is registered ahead: iOS asks for permission only right from a tap.
	useEffect(() => {
		if (!supported) return;
		void pushWorker()
			.then(async (registration) => {
				const found = await registration.pushManager.getSubscription();
				if (found !== null) setEndpoint(await sha256(found.endpoint));
			})
			.catch((reason: unknown) => setError(String(reason)));
	}, [supported]);
	const subscribe = async () => {
		setError(undefined);
		if ((await Notification.requestPermission()) !== "granted") return setError(t("denied"));
		setPending(true);
		try {
			const registration = await navigator.serviceWorker.getRegistration(PUSH_SCOPE);
			const push = (registration ?? (await pushWorker())).pushManager;
			// One made for another key, as before a restore, refuses a new one.
			await (await push.getSubscription())?.unsubscribe();
			const subscription = await push.subscribe({ userVisibleOnly: true, applicationServerKey: view.publicKey });
			const { endpoint: address, keys } = subscription.toJSON();
			const device = { endpoint: address!, p256dh: keys!.p256dh!, auth: keys!.auth! };
			await connect({ ...device, origin: location.origin, label: deviceName() });
			setEndpoint(await sha256(device.endpoint));
		} catch (reason) {
			setError(String(reason));
		} finally {
			setPending(false);
		}
	};
	// Safari on an iPhone has no push outside the Home Screen app.
	const phoneTab = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches;
	return (
		<Stack align="start" gap="small">
			<Heading level={2}>{t("thisPhone")}</Heading>
			{phoneTab ? <Secondary>{t("install")}</Secondary> : null}
			{!supported && !phoneTab ? <Secondary>{t("unsupported")}</Secondary> : null}
			{connected ? <Secondary>{t("connected")}</Secondary> : null}
			{supported && !connected ? (
				<Button
					data-alerts-connect
					disabled={view.publicKey === ""}
					hierarchy="primary"
					onClick={subscribe}
					pending={pending}
				>
					{t("connect")}
				</Button>
			) : null}
			<ErrorLine text={error} />
		</Stack>
	);
}

const SWITCHES = ["requests", "failures", "longRuns", "names"] as const;

function What({ settings, save }: { settings: Settings; save: (settings: Settings) => Promise<unknown> }) {
	const { t } = useMessages(messages);
	/** What is typed and not saved yet. */
	const [typed, setTyped] = useState<{ delay?: string; minutes?: string; from?: string; to?: string }>({});
	/** What was saved when the typing began, to say when someone else saves meanwhile. */
	const [began, setBegan] = useState<string>();
	const saved = [settings.delaySeconds, settings.longMinutes, settings.quiet.from, settings.quiet.to].join(" ");
	const delay = typed.delay ?? String(settings.delaySeconds);
	const minutes = typed.minutes ?? String(settings.longMinutes);
	const from = typed.from ?? settings.quiet.from;
	const to = typed.to ?? settings.quiet.to;
	const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
	const whole = (text: string, min: number, max: number) =>
		/^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;
	const valid =
		whole(delay, 0, 3600) &&
		whole(minutes, 1, 1440) &&
		[from, to].every((each) => /^([01]\d|2[0-3]):[0-5]\d$/.test(each));
	const saveTyped = async () => {
		await save({
			...settings,
			delaySeconds: Number(delay),
			longMinutes: Number(minutes),
			quiet: { ...settings.quiet, from, to, zone: zone() },
		});
		setTyped({});
		setBegan(undefined);
	};
	const field = (name: keyof typeof typed, label: string, value: string, keys: "numeric" | "text") => (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			<Input
				data-alerts-field={name}
				onValueChange={(next: string) => {
					setBegan(began ?? saved);
					setTyped({ ...typed, [name]: next });
				}}
				inputMode={keys}
				value={value}
			/>
		</Field.Root>
	);
	return (
		<Stack align="stretch" gap="small">
			<Heading level={2}>{t("settings")}</Heading>
			<RowList>
				{SWITCHES.map((name) => (
					<CheckRow
						checked={settings[name]}
						data={{ "data-alerts-switch": name }}
						{...(name === "names" ? { description: t("namesHint") } : {})}
						key={name}
						label={t(name)}
						onChange={(on) => void save({ ...settings, [name]: on })}
					/>
				))}
				<CheckRow
					checked={settings.quiet.on}
					data={{ "data-alerts-switch": "quiet" }}
					description={t("quietHint")}
					label={t("quiet")}
					onChange={(on) => void save({ ...settings, quiet: { ...settings.quiet, on, zone: zone() } })}
				/>
			</RowList>
			{field("delay", t("delay"), delay, "numeric")}
			{settings.longRuns ? field("minutes", t("longMinutes"), minutes, "numeric") : null}
			{settings.quiet.on ? (
				<Stack direction="row" gap="small" wrap="wrap">
					{field("from", t("from"), from, "text")}
					{field("to", t("to"), to, "text")}
				</Stack>
			) : null}
			{began === undefined || began === saved ? null : <Secondary>{t("elsewhere")}</Secondary>}
			<Button
				data-alerts-save
				disabled={!valid || Object.keys(typed).length === 0}
				onClick={saveTyped}
				style={{ alignSelf: "start" }}
			>
				{t("save")}
			</Button>
		</Stack>
	);
}

function Recent({ log }: { readonly log: readonly Sent[] }) {
	const { t } = useMessages(messages);
	const outcome = ({ problem }: Sent) =>
		problem === "" ? t("sent") : problem === "gone" ? t("gone") : t("failed", problem);
	return (
		<Stack align="stretch" gap="small">
			<Heading level={2}>{t("recent")}</Heading>
			{log.length === 0 ? <Secondary>{t("nothing")}</Secondary> : null}
			{log.map((sent) => (
				<div data-alerts-sent data-selectable key={sent.id}>
					<div>{`${sent.title}: ${sent.body}`}</div>
					<Secondary>{`${when(sent.at)} · ${sent.phone} · ${outcome(sent)}`}</Secondary>
				</div>
			))}
		</Stack>
	);
}
