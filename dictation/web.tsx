// The composer's microphone button, and the sign-in in the board's settings.

import { Button, Popover as ElanorPopover, IconButton, Text } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	Popover,
	type ThingSettingsProps,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useMessages,
	usePopup,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { type Capture, capture } from "./audio.ts";
import { BoardKind, DictationHome, type Problem } from "./contract.ts";
import { FLOW } from "./flows.ts";
import { messages } from "./messages.ts";
import { dictationPlugin } from "./plugin.ts";

const READ = ["status"] as const;
const HOME_READ = ["board"] as const;
const OAUTH = ["oauth"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, BoardKind, {
		title: messages.message("title"),
		icon: MicIcon,
		// Its sign-in is a setting: with no view it isn't listed at the top of Pi's sidebar.
		views: [],
		configuration: true,
		settings: { component: BoardSettings, read: READ },
	});
	composerPart(self, { slot: "controls", part: dictationPlugin.id("mic"), component: DictationButton });
	self.contribute(Translations, messages.translations);
});

function MicIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="20"
			stroke="currentColor"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="20"
		>
			<rect height="11" rx="3" width="6" x="9" y="3" />
			<path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
		</svg>
	);
}

function StopIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
			<rect height="12" rx="2" width="12" x="6" y="6" />
		</svg>
	);
}

/** Owners only: everyone else sees no button. */
function DictationButton(props: ComposerButtonProps) {
	const home = useHeld(DictationHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.board : "";
	const board = useThing(BoardKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof BoardKind>), READ);
	if (board.kind !== "ready" || board.held.can.manage === undefined) return null;
	return <Mic {...props} held={board.held} />;
}

type Held = ThingViewProps<typeof BoardKind, typeof READ>["held"];

/** One recording: its capture, and its calls in order. */
type Recording = { stop: () => void };

function Mic({ held, insert }: ComposerButtonProps & { held: Held }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const popup = usePopup();
	const [state, setState] = useState<"idle" | "listening" | "writing">("idle");
	const [heard, setHeard] = useState("");
	const [problem, setProblem] = useState<Problem | "noMic">("");
	const recording = useRef<Recording>(undefined);
	// Leaving the composer releases the microphone.
	useEffect(() => () => recording.current?.stop(), []);

	const start = async () => {
		const manage = held.can.manage!;
		setProblem("");
		setHeard("");
		setState("listening");
		const fail = (why: Problem | "noMic") => {
			setProblem(why);
			setState("idle");
			recording.current = undefined;
		};
		let id = "";
		let over = false;
		let stopCapture: Capture | undefined;
		// The calls in order: audio captured while the socket opens waits for it.
		let calls: Promise<unknown> = Promise.resolve();
		const take = { stop: () => {} };
		recording.current = take;
		let opened: (ok: boolean) => void = () => {};
		calls = new Promise<boolean>((resolve) => {
			opened = resolve;
		});
		const onAudio = (audio: string) => {
			calls = calls.then(async () => {
				if (id === "") return;
				const result = await action.overlap((ctx) => manage.send({ id, audio }, ctx));
				if (result.kind === "done") setHeard(result.value.text);
			});
		};
		take.stop = () => {
			if (over) return;
			over = true;
			stopCapture?.();
			setState("writing");
			calls = calls.then(async () => {
				if (id === "") return;
				const result = await action.overlap((ctx) => manage.finish({ id }, ctx));
				if (result.kind !== "done") return fail("unreachable");
				const { text, problem } = result.value;
				if (text !== "") insert(text);
				fail(problem);
			});
		};
		try {
			stopCapture = await capture(onAudio);
		} catch {
			opened(false);
			return fail("noMic");
		}
		if (over) stopCapture();
		const result = await action.overlap((ctx) => manage.start({ language: navigator.language.slice(0, 2) }, ctx));
		if (result.kind === "done") id = result.value.id;
		if (id === "") {
			over = true;
			stopCapture();
			fail(result.kind === "done" ? result.value.problem : "unreachable");
		}
		opened(id !== "");
	};

	if (!held.data.status.signedIn) {
		return (
			<Popover.Root popup={popup}>
				<Popover.Trigger render={<IconButton aria-label={t("start")} hierarchy="tertiary" />}>
					<MicIcon />
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner side="top">
						<Popover.Popup>
							<SignIn held={held} />
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		);
	}
	const note =
		problem !== "" ? t(problem) : state === "idle" ? "" : heard || t(state === "writing" ? "writing" : "listening");
	return (
		<ElanorPopover.Root
			modal={false}
			onOpenChange={(open) => {
				if (!open && state === "idle") setProblem("");
			}}
			open={note !== ""}
		>
			<ElanorPopover.Trigger
				nativeButton
				render={
					<IconButton
						aria-label={t(state === "listening" ? "stop" : "start")}
						aria-pressed={state === "listening"}
						data-dictation=""
						disabled={state === "writing"}
						hierarchy={state === "listening" ? "primary" : "tertiary"}
						onClick={() => (state === "listening" ? recording.current?.stop() : void start())}
					/>
				}
			>
				{state === "listening" ? <StopIcon /> : <MicIcon />}
			</ElanorPopover.Trigger>
			<ElanorPopover.Portal>
				<ElanorPopover.Positioner align="end" collisionPadding={8} side="top" sideOffset={8}>
					<ElanorPopover.Popup finalFocus={false} initialFocus={false}>
						<output
							style={{
								display: "block",
								maxWidth: "min(20rem, calc(100vw - 1rem))",
								padding: "var(--semantic-dimension-space-gap-small)",
							}}
						>
							<Text>{note}</Text>
						</output>
					</ElanorPopover.Popup>
				</ElanorPopover.Positioner>
			</ElanorPopover.Portal>
		</ElanorPopover.Root>
	);
}

function SignIn({ held }: { held: Held }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const manage = held.can.manage;
	return (
		<div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", padding: "0.75rem", maxWidth: "24rem" }}>
			<SignInForm
				flow={FLOW}
				methods={OAUTH}
				name={t("claude")}
				onDone={(attempt) => action.run((ctx) => manage!.signIn({ attempt }, ctx))}
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}

function BoardSettings({ held }: ThingSettingsProps<typeof BoardKind, typeof READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	if (!held.data.status.signedIn) return <SignIn held={held} />;
	return (
		<div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", alignItems: "start" }}>
			<Text>{t("signedIn")}</Text>
			<Button hierarchy="tertiary" onClick={() => action.run((ctx) => held.can.manage!.signOut(ctx))}>
				{t("signOut")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}
