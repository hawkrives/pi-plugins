// Autocompact's web facet: /autocompact slash completion & composer command, Cmd+K command, configuration sheet,
// and the Global / Workspace defaults settings page.

import { Button, Field, Fieldset, Input, Stack } from "@earendil-works/elanor-react";
import {
	defineFacet,
	idOf,
	PI_WORKSPACE,
	type SessionId,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, type CompactionSettings, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckRow,
	type Command,
	Components,
	CompressIcon,
	command,
	componentOf,
	ErrorLine,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	type ThingViewProps,
	thingPage,
	useAction,
	useCommand,
	useHeld,
	useMessages,
	useSheet,
	useThing,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	Composer,
	type ComposerProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useCallback, useEffect, useMemo, useState } from "react";
import { PageColumn, Secondary } from "../shared/page.tsx";
import { AutocompactDefaultsKind, AutocompactDefaultsView } from "./contract.ts";
import { AutocompactIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { autocompactPlugin } from "./plugin.ts";
import {
	type AutocompactDefaults,
	applyCompactionChange,
	DEFAULT_BACKGROUND_TOKENS,
	DEFAULT_KEEP_RECENT_TOKENS,
	formatTokens,
	parseAutocompactArg,
	resolveEffectivePolicy,
	WINDOW_PRESETS,
} from "./policy.ts";

const COMMAND_NAME = "autocompact";
const COMMAND_REGEX = /^\/autocompact(?:\s+([\s\S]*))?$/;
const DEFAULTS_READ = ["defaults"] as const;
const AGENT_READ = ["settings", "model", "main"] as const;
const NO_READ = [] as const;
const SHEET_ID = "autocompact";

export const AutocompactCommand: Command = {
	id: autocompactPlugin.id("configure"),
	title: messages.message("commandTitle"),
	icon: CompressIcon,
};

export default defineFacet((_host, self) => {
	thingPage(self, AutocompactDefaultsKind, {
		title: messages.message("defaultsPageTitle"),
		icon: AutocompactIcon,
		views: [
			{
				id: AutocompactDefaultsView,
				title: messages.message("defaultsPageTitle"),
				area: "main",
				component: DefaultsPage,
				read: DEFAULTS_READ,
			},
		],
	});

	composerPart(self, {
		slot: "suggestions",
		part: autocompactPlugin.id("command"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commandsTitle"), source: AutocompactSource },
	});

	command(self, AutocompactCommand);
	self.contribute(Components, [
		componentOf(Composer, AutocompactComposer as ComponentType<ComposerProps>, { replaces: true }),
	]);
	self.contribute(Translations, messages.translations);
});

/** `/autocompact` in the composer's `/` completion list when the reader may configure the conversation. */
function AutocompactSource({ query, where, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = where;
	const params = session === undefined || conversation === undefined ? undefined : { session, conversation };
	const hold = useHeld(AgentConversation, params, NO_READ);
	const known = params === undefined || hold.kind !== "loading";
	const configures = hold.kind === "ready" && hold.held.can.configure !== undefined;
	const hint = t("slashHint");
	useEffect(() => {
		const score = rankLabel(query, COMMAND_NAME);
		const items =
			configures && score > 0
				? [{ key: COMMAND_NAME, label: COMMAND_NAME, hint, score, insert: `/${COMMAND_NAME} ` }]
				: [];
		report({ query, items, done: known });
	}, [query, report, configures, known, hint]);
	return null;
}

function saidText(parts: readonly SendPart[]): string {
	return parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join("");
}

function contextWindowOf(
	models: readonly ProviderRows[] | undefined,
	provider: string | undefined,
	modelId: string | undefined,
): number | undefined {
	if (models === undefined || provider === undefined || modelId === undefined) return undefined;
	const row = models.find((entry) => entry.provider === provider);
	return row?.models.find((info) => info.model === modelId)?.contextWindow;
}

/** Wraps `Composer` to intercept `/autocompact [arg]` on send and bind the `Autocompact…` command. */
function AutocompactComposer({
	BuiltIn,
	send,
	...props
}: ComposerProps & { readonly BuiltIn?: ComponentType<ComposerProps> }) {
	const { session, conversation, workspace } = props.where;
	const sheet = useSheet();
	const agentHold = useSessionAgent(session ?? ("" as SessionId), AGENT_READ);
	const models = useSessionModels(session, "own");
	const canConfigure =
		session !== undefined &&
		conversation !== undefined &&
		agentHold.kind === "ready" &&
		agentHold.held.can.configure !== undefined;

	useCommand(AutocompactCommand, canConfigure ? () => sheet.open(SHEET_ID) : undefined);

	const activeModel = useMemo(() => {
		if (agentHold.kind !== "ready" || conversation === undefined) return undefined;
		const rows = agentHold.held.data.settings.rows;
		const own = rows.find((row) => row.conversation === conversation);
		const main =
			agentHold.held.data.main === null
				? undefined
				: rows.find((row) => row.conversation === agentHold.held.data.main);
		return own?.model ?? main?.model ?? agentHold.held.data.model ?? undefined;
	}, [agentHold, conversation]);

	const activeCompaction = useMemo(() => {
		if (agentHold.kind !== "ready" || conversation === undefined) return undefined;
		return agentHold.held.data.settings.rows.find((row) => row.conversation === conversation)?.compaction;
	}, [agentHold, conversation]);

	const modelKey = activeModel === undefined ? undefined : `${activeModel.provider}/${activeModel.model}`;
	const shownModels = models.kind === "ready" ? models.rows : undefined;
	const contextWindow = contextWindowOf(shownModels, activeModel?.provider, activeModel?.model);

	const wrappedSend: ComposerProps["send"] = useCallback(
		async (parts, how, ctx, handOver) => {
			if (session === undefined || conversation === undefined) {
				return send(parts, how, ctx, handOver);
			}
			const match = COMMAND_REGEX.exec(saidText(parts).trim());
			if (match === null) {
				return send(parts, how, ctx, handOver);
			}
			if (agentHold.kind !== "ready" || agentHold.held.can.configure === undefined) {
				throw new Error("You don't have permission to configure autocompact in this session.");
			}
			const parsed = parseAutocompactArg(match[1] ?? "");
			if (parsed.kind === "open") {
				sheet.open(SHEET_ID);
				return;
			}
			if (parsed.kind === "error") {
				throw new Error(parsed.message);
			}
			const scope = modelKey !== undefined ? "model" : "conversation";
			if (parsed.kind === "window" && (contextWindow === undefined || contextWindow <= 0)) {
				throw new Error("Current model's context window is unknown; open Autocompact… to configure.");
			}
			const next = applyCompactionChange(activeCompaction, {
				scope,
				modelKey,
				contextWindow,
				window: parsed.kind === "auto" ? "auto" : parsed.kind === "window" ? parsed.tokens : undefined,
				enabled: parsed.kind === "enabled" ? parsed.enabled : undefined,
			});
			await agentHold.held.can.configure.setCompaction({ conversation, compaction: next }, ctx);
		},
		[session, conversation, agentHold, send, sheet, modelKey, contextWindow, activeCompaction],
	);

	if (BuiltIn === undefined) return null;
	return (
		<>
			<BuiltIn {...props} send={wrappedSend} />
			{session !== undefined && conversation !== undefined && sheet.isOpen(SHEET_ID) ? (
				<AutocompactSheet
					conversation={conversation}
					contextWindow={contextWindow}
					modelKey={modelKey}
					onClose={() => sheet.close()}
					session={session}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}

type Scope = "model" | "conversation" | "workspace" | "global";

/** Nearest defaults thing at `workspace` (or `PI_WORKSPACE`). */
function useNearestAutocompact(workspace: WorkspaceId) {
	const list = useThings(workspace, { kind: AutocompactDefaultsKind });
	const row = list.kind === "ready" ? list.rows.findLast((each) => !each.hidden) : undefined;
	const thing = row === undefined ? undefined : idOf(AutocompactDefaultsKind, row);
	const home = row === undefined ? undefined : (row.from ?? workspace);
	const hold = useThing(AutocompactDefaultsKind, home ?? workspace, thing, DEFAULTS_READ);
	return { list, row, home, hold };
}

function AutocompactSheet({
	session,
	conversation,
	workspace,
	modelKey,
	contextWindow,
	onClose,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly workspace: WorkspaceId;
	readonly modelKey: string | undefined;
	readonly contextWindow: number | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const agentHold = useSessionAgent(session, AGENT_READ);
	const nearest = useNearestAutocompact(workspace);
	const globalNearest = useNearestAutocompact(PI_WORKSPACE);
	const action = useAction();

	const currentCompaction: CompactionSettings | null | undefined =
		agentHold.kind === "ready"
			? agentHold.held.data.settings.rows.find((row) => row.conversation === conversation)?.compaction
			: undefined;
	const defaults = nearest.hold.kind === "ready" ? nearest.hold.held.data.defaults : undefined;

	const effective = useMemo(
		() =>
			resolveEffectivePolicy({
				contextWindow,
				modelKey,
				conversation: currentCompaction,
				defaults,
			}),
		[contextWindow, modelKey, currentCompaction, defaults],
	);

	const [scope, setScope] = useState<Scope>(modelKey !== undefined ? "model" : "conversation");
	const [enabled, setEnabled] = useState<boolean>(effective.enabled);
	const [windowInput, setWindowInput] = useState<string>(
		effective.window === undefined || effective.window === contextWindow ? "auto" : String(effective.window),
	);
	const [keepRecentInput, setKeepRecentInput] = useState<string>(String(effective.keepRecentTokens));
	const [backgroundInput, setBackgroundInput] = useState<string>(String(effective.backgroundTokens));
	const [error, setError] = useState<string | undefined>(undefined);

	const canWorkspace =
		nearest.home === workspace && nearest.hold.kind === "ready" && nearest.hold.held.can.configure !== undefined;
	const canGlobal = globalNearest.hold.kind === "ready" && globalNearest.hold.held.can.configure !== undefined;

	const scopeOptions = useMemo(() => {
		const opts: { value: Scope; label: string }[] = [];
		if (modelKey !== undefined) opts.push({ value: "model", label: t("scopeModel") });
		opts.push({ value: "conversation", label: t("scopeConversation") });
		if (canWorkspace) opts.push({ value: "workspace", label: t("scopeWorkspace") });
		if (canGlobal) opts.push({ value: "global", label: t("scopeGlobal") });
		return opts;
	}, [modelKey, canWorkspace, canGlobal, t]);

	const presetOptions = useMemo(
		() => [
			{ value: "auto", label: t("presetAuto") },
			...WINDOW_PRESETS.map((preset) => ({ value: String(preset), label: formatTokens(preset) })),
		],
		[t],
	);

	const presetValue = WINDOW_PRESETS.some((p) => String(p) === windowInput.trim()) ? windowInput.trim() : "auto";

	const save = async () => {
		setError(undefined);
		const trimmedWindow = windowInput.trim();
		let parsedWindow: number | "auto" = "auto";
		if (trimmedWindow !== "" && trimmedWindow.toLowerCase() !== "auto") {
			const parsed = parseAutocompactArg(trimmedWindow);
			if (parsed.kind === "error") {
				setError(parsed.message);
				return;
			}
			if (parsed.kind === "window") parsedWindow = parsed.tokens;
		}
		const keepRecent = Number(keepRecentInput.trim());
		const background = Number(backgroundInput.trim());
		if (!Number.isSafeInteger(keepRecent) || keepRecent < 0) {
			setError("Keep recent tokens must be a non-negative integer.");
			return;
		}
		if (!Number.isSafeInteger(background) || background < 0) {
			setError("Background lead tokens must be a non-negative integer.");
			return;
		}

		await action.run(async (ctx) => {
			if (scope === "model" || scope === "conversation") {
				if (agentHold.kind !== "ready" || agentHold.held.can.configure === undefined) {
					throw new Error("Cannot configure this session.");
				}
				const next = applyCompactionChange(currentCompaction, {
					scope,
					modelKey,
					contextWindow,
					window: parsedWindow,
					enabled,
					keepRecentTokens: keepRecent,
					backgroundTokens: background,
				});
				await agentHold.held.can.configure.setCompaction({ conversation, compaction: next }, ctx);
			} else {
				const target = scope === "workspace" ? nearest.hold : globalNearest.hold;
				if (target.kind !== "ready" || target.held.can.configure === undefined) {
					throw new Error("Cannot configure defaults at this scope.");
				}
				const prev: AutocompactDefaults = target.held.data.defaults;
				const next: AutocompactDefaults = {
					...prev,
					enabled,
					window: parsedWindow,
					keepRecentTokens: keepRecent,
					backgroundTokens: background,
				};
				await target.held.can.configure.setDefaults(next, ctx);
			}
			onClose();
		});
	};

	const reset = async () => {
		setError(undefined);
		await action.run(async (ctx) => {
			if (scope === "model" || scope === "conversation") {
				if (agentHold.kind !== "ready" || agentHold.held.can.configure === undefined) return;
				const next = applyCompactionChange(currentCompaction, {
					scope,
					modelKey,
					contextWindow,
					window: "auto",
					enabled: true,
					keepRecentTokens: DEFAULT_KEEP_RECENT_TOKENS,
					backgroundTokens: DEFAULT_BACKGROUND_TOKENS,
				});
				await agentHold.held.can.configure.setCompaction({ conversation, compaction: next }, ctx);
			} else {
				const target = scope === "workspace" ? nearest.hold : globalNearest.hold;
				if (target.kind !== "ready" || target.held.can.configure === undefined) return;
				await target.held.can.configure.setDefaults({}, ctx);
			}
			onClose();
		});
	};

	const thresholdText = !effective.enabled
		? t("disabledStatus")
		: effective.blockingThreshold === undefined
			? t("unknownWindow")
			: t(
					"thresholds",
					formatTokens(effective.blockingThreshold),
					effective.backgroundThreshold === undefined ? null : formatTokens(effective.backgroundThreshold),
				);

	return (
		<SheetFrame onClose={onClose} title={t("title")}>
			<Stack align="stretch" gap="large">
				<Secondary>{t("subtitle")}</Secondary>

				<RowList>
					<ValueRow
						label={t("modelLabel")}
						value={
							modelKey === undefined
								? t("noModel")
								: contextWindow === undefined
									? modelKey
									: `${modelKey} (${formatTokens(contextWindow)})`
						}
					/>
					<ValueRow label={t("effectiveLabel")} value={thresholdText} />
					<PickRow label={t("scopeLabel")} onPick={setScope} options={scopeOptions} value={scope} />
				</RowList>
				<RowNote>{t("scopeNote")}</RowNote>

				<Stack align="stretch" gap="small">
					<RowList>
						<CheckRow checked={enabled} label={t("enabledLabel")} onChange={setEnabled} />
						<PickRow
							label={t("windowLabel")}
							onPick={(val) => {
								setEnabled(true);
								setWindowInput(val);
							}}
							options={presetOptions}
							value={presetValue}
						/>
					</RowList>

					<Field.Root>
						<Field.Label>{t("customLabel")}</Field.Label>
						<Input
							onChange={(e) => setWindowInput(e.target.value)}
							placeholder={t("customPlaceholder")}
							value={windowInput}
						/>
					</Field.Root>
				</Stack>

				<Fieldset.Root>
					<Fieldset.Legend>{t("advancedHeading")}</Fieldset.Legend>
					<Stack align="stretch" gap="small">
						<Field.Root>
							<Field.Label>{t("keepRecentLabel")}</Field.Label>
							<Input onChange={(e) => setKeepRecentInput(e.target.value)} value={keepRecentInput} />
						</Field.Root>
						<Field.Root>
							<Field.Label>{t("backgroundLabel")}</Field.Label>
							<Input onChange={(e) => setBackgroundInput(e.target.value)} value={backgroundInput} />
						</Field.Root>
					</Stack>
				</Fieldset.Root>

				{error !== undefined ? <ErrorLine text={error} /> : null}
				{action.error !== undefined ? <ErrorLine text={action.error} /> : null}

				<Stack direction="row" gap="small" style={{ justifyContent: "flex-end" }}>
					<Button hierarchy="tertiary" onClick={() => void reset()} pending={action.pending}>
						{t("reset")}
					</Button>
					<Button hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button hierarchy="primary" onClick={() => void save()} pending={action.pending}>
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}

type DefaultsProps = ThingViewProps<typeof AutocompactDefaultsKind, typeof DEFAULTS_READ>;

/** Global or workspace Autocompact defaults page (`AutocompactDefaultsKind`). */
function DefaultsPage({ held }: DefaultsProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const canEdit = held.can.configure !== undefined;
	const defaults = held.data.defaults;

	const [enabled, setEnabled] = useState<boolean>(defaults.enabled ?? true);
	const [windowInput, setWindowInput] = useState<string>(
		defaults.window === undefined ? "auto" : String(defaults.window),
	);
	const [keepRecentInput, setKeepRecentInput] = useState<string>(
		String(defaults.keepRecentTokens ?? DEFAULT_KEEP_RECENT_TOKENS),
	);
	const [backgroundInput, setBackgroundInput] = useState<string>(
		String(defaults.backgroundTokens ?? DEFAULT_BACKGROUND_TOKENS),
	);
	const [error, setError] = useState<string | undefined>(undefined);
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		setEnabled(defaults.enabled ?? true);
		setWindowInput(defaults.window === undefined ? "auto" : String(defaults.window));
		setKeepRecentInput(String(defaults.keepRecentTokens ?? DEFAULT_KEEP_RECENT_TOKENS));
		setBackgroundInput(String(defaults.backgroundTokens ?? DEFAULT_BACKGROUND_TOKENS));
	}, [defaults]);

	const save = async () => {
		setError(undefined);
		setSavedNotice(false);
		const trimmed = windowInput.trim();
		let parsedWindow: number | "auto" | undefined = "auto";
		if (trimmed !== "" && trimmed.toLowerCase() !== "auto") {
			const parsed = parseAutocompactArg(trimmed);
			if (parsed.kind === "error") {
				setError(parsed.message);
				return;
			}
			if (parsed.kind === "window") parsedWindow = parsed.tokens;
		}
		const keepRecent = Number(keepRecentInput.trim());
		const background = Number(backgroundInput.trim());
		if (!Number.isSafeInteger(keepRecent) || keepRecent < 0) {
			setError("Keep recent tokens must be a non-negative integer.");
			return;
		}
		if (!Number.isSafeInteger(background) || background < 0) {
			setError("Background lead tokens must be a non-negative integer.");
			return;
		}
		await action.run((ctx) =>
			held.can.configure!.setDefaults(
				{
					...defaults,
					enabled,
					window: parsedWindow,
					keepRecentTokens: keepRecent,
					backgroundTokens: background,
				},
				ctx,
			),
		);
		setSavedNotice(true);
	};

	return (
		<PageColumn>
			<Secondary>{t("subtitle")}</Secondary>
			{Object.keys(defaults).length === 0 ? <Secondary>{t("defaultsEmpty")}</Secondary> : null}

			<RowList>
				<CheckRow checked={enabled} disabled={!canEdit} label={t("enabledLabel")} onChange={setEnabled} />
			</RowList>

			<Field.Root>
				<Field.Label>{t("windowFieldLabel")}</Field.Label>
				<Input
					disabled={!canEdit}
					onChange={(e) => setWindowInput(e.target.value)}
					placeholder={t("customPlaceholder")}
					value={windowInput}
				/>
			</Field.Root>

			<Field.Root>
				<Field.Label>{t("keepRecentLabel")}</Field.Label>
				<Input disabled={!canEdit} onChange={(e) => setKeepRecentInput(e.target.value)} value={keepRecentInput} />
			</Field.Root>

			<Field.Root>
				<Field.Label>{t("backgroundLabel")}</Field.Label>
				<Input disabled={!canEdit} onChange={(e) => setBackgroundInput(e.target.value)} value={backgroundInput} />
			</Field.Root>

			{error !== undefined ? <ErrorLine text={error} /> : null}
			{action.error !== undefined ? <ErrorLine text={action.error} /> : null}
			{savedNotice ? <Secondary>{t("saved")}</Secondary> : null}

			{canEdit ? (
				<Stack direction="row" gap="small" style={{ justifyContent: "flex-end" }}>
					<Button hierarchy="primary" onClick={() => void save()} pending={action.pending}>
						{t("save")}
					</Button>
				</Stack>
			) : null}
		</PageColumn>
	);
}
