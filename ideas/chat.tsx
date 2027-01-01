// A new idea as a chat: the person says it, the agent of a session made for it asks what it needs to know, and files it.
// The session's own transcript and composer are drawn here, under the ideas it filed.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import type { Context, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type SendPart, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	RowList,
	type ThingViewProps,
	TitleRow,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useMainConversation, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type HandOver,
	type SendHow,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptColumn,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type CSSProperties,
	type ReactNode,
	type Ref,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { LoadingStatus, Secondary } from "../shared/page.tsx";
import type { TasksKind } from "../tasks/contract.ts";
import type { Idea, IdeasKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { revealed } from "./own.ts";

const NO_READ = [] as const;

/** The pane's whole height: what it shows scrolls by itself, over the composer. */
const PANE: CSSProperties = {
	blockSize: "100%",
	display: "flex",
	flexDirection: "column",
	gap: "var(--semantic-dimension-space-gap-small)",
	minBlockSize: 0,
};
const HEAD: CSSProperties = { paddingBlockStart: "var(--semantic-dimension-space-padding-large)" };
/** The question over its composer, in the middle of what is left. */
const START: CSSProperties = { flex: 1, minBlockSize: 0, overflowY: "auto", display: "grid", alignContent: "center" };

type Held = ThingViewProps<typeof IdeasKind, readonly ["open", "ended", "chats"]>["held"];
type Tasks = ThingViewProps<typeof TasksKind, readonly []>["held"];

export function Chat({
	held,
	tasks,
	session,
	filed,
	heading,
	onStarted,
	onLeave,
	onForm,
	onIdea,
}: {
	readonly held: Held;
	readonly tasks: Tasks;
	/** None until the first message. */
	readonly session: SessionId | undefined;
	/** The ideas its agent recorded. */
	readonly filed: readonly Idea[];
	readonly heading: Ref<HTMLDivElement>;
	readonly onStarted: (session: SessionId) => void;
	readonly onLeave: () => void;
	readonly onForm: () => void;
	readonly onIdea: (idea: Idea) => void;
}) {
	const { t } = useMessages(messages);
	const ending = useAction(held);
	const manage = held.can.manage;
	const end = async () => {
		if (manage === undefined || session === undefined) return;
		const result = await ending.run((ctx) => manage.endChat({ session }, ctx));
		if (result.kind === "done") onLeave();
	};
	const done = filed.length > 0;
	return (
		<div data-ideas-chat={session ?? "new"} style={PANE}>
			<TranscriptColumn>
				<div ref={heading} style={HEAD} tabIndex={-1}>
					<TitleRow
						actions={
							<Stack direction="row" gap="small">
								{done ? null : (
									<Button data-ideas-back hierarchy="tertiary" onClick={onLeave}>
										{t("back")}
									</Button>
								)}
								{session === undefined ? (
									<Button data-ideas-by-hand hierarchy="secondary" onClick={onForm}>
										{t("byHand")}
									</Button>
								) : (
									<Button
										data-ideas-end
										hierarchy={done ? "primary" : "secondary"}
										onClick={end}
										pending={ending.pending}
									>
										{t(done ? "closeChat" : "discard")}
									</Button>
								)}
							</Stack>
						}
						level={1}
						name={t("add")}
					/>
					<ErrorLine text={ending.error} />
				</div>
			</TranscriptColumn>
			{session === undefined ? (
				<Start held={held} onStarted={onStarted} tasks={tasks} />
			) : (
				<Talk key={session} session={session}>
					{done ? (
						<div data-ideas-filed>
							<RowList>
								{filed.map((idea) => (
									<ValueRow
										description={t(idea.state === "open" ? "filed" : idea.state)}
										key={idea.idea}
										label={revealed(idea.title)}
										onChoose={() => onIdea(idea)}
									/>
								))}
							</RowList>
						</div>
					) : null}
				</Talk>
			)}
		</div>
	);
}

type StartProps = { readonly held: Held; readonly onStarted: (session: SessionId) => void };

/** The question over its composer, once it is known where the chat's session goes: beside the tasks'. */
function Start({ tasks, ...props }: StartProps & { readonly tasks: Tasks }) {
	const { t } = useMessages(messages);
	const finding = useAction(tasks);
	const [place, setPlace] = useState<WorkspaceId>();
	const look = useEffectEvent(async () => {
		const manage = tasks.can.manage;
		if (manage === undefined) return;
		const result = await finding.run((ctx) => manage.place({}, ctx));
		if (result.kind === "done") setPlace(result.value);
	});
	useEffect(() => {
		void look();
	}, []);
	if (props.held.can.manage === undefined || tasks.can.manage === undefined) return <NotAvailable />;
	return (
		<div style={START}>
			<TranscriptColumn>
				<Stack align="stretch" gap="large">
					<Stack align="center" gap="xSmall" style={{ textAlign: "center" }}>
						<Heading level={2}>{t("ask")}</Heading>
						<Secondary>{t("askHint")}</Secondary>
					</Stack>
					<ErrorLine text={finding.error} />
					<LoadingStatus label={place === undefined && finding.error === undefined ? t("preparing") : undefined} />
					{place === undefined ? null : <First {...props} place={place} />}
				</Stack>
			</TranscriptColumn>
		</div>
	);
}

/** The composer of the first message, which makes the session and goes to its agent. */
function First({ held, onStarted, place }: StartProps & { readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const composer = useRef<ComposerHandle>(null);
	const offered = useSessionModels(place, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const nearest = useNearestDefaults(place);
	const [picked, setPicked] = useState<ModelChoice>();
	const usual = nearest.kind === "ready" ? (nearest.defaults?.model ?? firstOffered(models)) : undefined;
	const model = picked ?? usual ?? null;
	const footer = useMemo(
		() => <ModelPicker addProvidersAt={place} models={models} onChange={setPicked} value={model} variant="ghost" />,
		[place, models, model],
	);
	const where = useMemo(() => ({ workspace: place }), [place]);
	/** Whether the person is still here: a slow make must not move a page they have left. */
	const here = useRef(false);
	useEffect(() => {
		here.current = true;
		return () => {
			here.current = false;
		};
	}, []);
	if (manage === undefined) return null;
	const send = async (_parts: readonly SendPart[], _how: SendHow, context: Context, handOver?: HandOver) => {
		const { session } = await manage.chat(model === null ? {} : { model }, context);
		handOver?.(session);
		if (here.current) onStarted(session);
	};
	return (
		<AttachDrop to={composer}>
			<div>
				<ErrorLine
					text={
						offered.kind === "failed" ? offered.error : offered.kind === "unavailable" ? offered.why : undefined
					}
				/>
				<Composer
					draft="natsume.ideas/new"
					footer={footer}
					placeholder={t("askPlaceholder")}
					ref={composer}
					send={send}
					where={where}
				/>
			</div>
		</AttachDrop>
	);
}

/** The chat's session: its transcript, then `children` over its composer. */
function Talk({ session, children }: { readonly session: SessionId; readonly children: ReactNode }) {
	const composer = useRef<SessionComposerHandle>(null);
	const hold = useMainConversation(session);
	const main = hold.kind === "ready" ? hold.main : undefined;
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(session);
	useHeld(SessionPresence, { session }, NO_READ);
	if (hold.kind === "unavailable") return <NotAvailable />;
	return (
		<AttachDrop to={composer}>
			<div style={{ ...PANE, flex: 1, blockSize: "auto" }}>
				<ErrorLine text={hold.kind === "failed" ? hold.error : error} />
				<Transcript
					conversation={main}
					onPickModel={writes ? () => composer.current?.pickModel() : undefined}
					onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
					onShown={onShown}
					session={session}
				/>
				<TranscriptDock>
					{children}
					{writes && main !== undefined ? (
						<SessionComposer conversation={main} key={main} ref={composer} session={session} />
					) : null}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}
