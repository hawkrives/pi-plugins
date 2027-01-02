// The sync with the other machine, as a person sees it: how it goes, its settings, what would go, and the choice
// between two versions of an idea.

import { Button, Field, Heading, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	ConfirmPopover,
	ErrorLine,
	RowList,
	SheetFrame,
	type ThingViewProps,
	useAction,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { READING, Secondary } from "../shared/page.tsx";
import { type Conflict, type Idea, type IdeasKind, TEXT_MAX, TITLE_MAX, type Would } from "./contract.ts";
import { messages } from "./messages.ts";
import { ARM_AFTER, place, problem, revealed, trimmed } from "./own.ts";

type Held = ThingViewProps<typeof IdeasKind, readonly ["open", "ended", "sync", "conflicts"]>["held"];

/** The other machine, as the page calls it. */
export function usePeer(held: Held): string {
	const { t } = useMessages(messages);
	return revealed(held.data.sync.peer) || t("otherMachine");
}

/** Asks the other machine once, as the page opens. */
export function useSyncNow(held: Held): void {
	const action = useAction(held);
	const sync = useEffectEvent(() => {
		const { manage } = held.can;
		if (manage !== undefined && held.data.sync.side === "other") void action.run((ctx) => manage.syncNow({}, ctx));
	});
	useEffect(() => {
		sync();
	}, []);
}

/** How the sync goes, in a line; nothing without one. */
export function SyncLine({ held }: { readonly held: Held }) {
	const { t, locale } = useMessages(messages);
	const peer = usePeer(held);
	const { side, owners, problem: why, lastAt, refused } = held.data.sync;
	if (side === "none") return null;
	const at = new Date(lastAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
	return (
		<div data-ideas-sync-line>
			{owners.length === 0 ? <Secondary>{t("noOwners")}</Secondary> : null}
			{why === "" ? null : <ErrorLine text={t("syncFailed", why)} />}
			{lastAt === 0 ? (
				why === "" ? (
					<Secondary>{t("notSynced")}</Secondary>
				) : null
			) : (
				<Secondary>{t("synced", peer, at)}</Secondary>
			)}
			{refused === 0 ? null : (
				<Secondary>{t(side === "main" ? "refusedHere" : "refusedThere", refused, peer)}</Secondary>
			)}
		</div>
	);
}

type Review = { readonly owners: readonly string[]; readonly ideas: readonly Would[] };

/** What a person types in the settings: kept by the page, as a window that changes its width draws the sheet anew. */
export type SyncDraft = {
	readonly address: string;
	readonly token: string;
	/** One owner a line; none until the person types. */
	readonly owners: string | undefined;
	/** What the person was shown would go; none until they look. */
	readonly would: Review | undefined;
	/** The new token, shown until the sheet closes. */
	readonly made: string;
};
export const NO_DRAFT: SyncDraft = { address: "", token: "", owners: undefined, would: undefined, made: "" };

export function SyncSettings({
	held,
	draft,
	onDraft,
}: {
	readonly held: Held;
	readonly draft: SyncDraft;
	readonly onDraft: (draft: SyncDraft) => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const { side, address } = held.data.sync;
	const action = useAction(held);
	const type = (change: Partial<SyncDraft>) => onDraft({ ...draft, ...change });
	if (manage === undefined) return null;
	const letIn = async () => {
		const result = await action.run((ctx) => manage.letIn({}, ctx));
		if (result.kind === "done") type({ made: result.value.token });
	};
	const connect = async () => {
		const result = await action.run((ctx) => manage.connect({ address: draft.address, token: draft.token }, ctx));
		if (result.kind === "done") type({ address: "", token: "" });
	};
	return (
		<Stack align="stretch" data-ideas-sync-settings gap="large">
			{side === "none" ? (
				<Secondary>{t("syncHint")}</Secondary>
			) : (
				<Stack align="stretch" gap="small">
					<Secondary>{side === "main" ? t("isMain") : t("isOther", address)}</Secondary>
					<SyncLine held={held} />
				</Stack>
			)}
			<Owners draft={draft} held={held} onType={type} />
			{side === "other" ? null : (
				<Stack align="stretch" gap="small">
					<Heading level={3}>{t("letIn")}</Heading>
					<Secondary>{t("letInHint")}</Secondary>
					{draft.made === "" ? null : (
						<Stack align="stretch" gap="xSmall">
							<Secondary>{t("tokenOnce")}</Secondary>
							<code data-ideas-token data-selectable style={READING}>
								{draft.made}
							</code>
						</Stack>
					)}
					<div>
						{side === "none" ? (
							<Button data-ideas-let-in hierarchy="secondary" onClick={letIn} pending={action.pending}>
								{t("makeToken")}
							</Button>
						) : (
							<ConfirmPopover
								act={t("newToken")}
								data={{ "data-ideas-new-token": "" }}
								onConfirm={async (ctx) => type({ made: (await manage.letIn({}, ctx)).token })}
								text={t("newTokenHint")}
								title={t("newTokenTitle")}
								trigger={<Button hierarchy="secondary">{t("newToken")}</Button>}
							/>
						)}
					</div>
				</Stack>
			)}
			{side === "none" ? (
				<Stack align="stretch" gap="small">
					<Heading level={3}>{t("connect")}</Heading>
					<Secondary>{t("connectHint")}</Secondary>
					<Field.Root>
						<Field.Label>{t("address")}</Field.Label>
						<Input
							data-ideas-address
							maxLength={500}
							onValueChange={(value: string) => type({ address: value })}
							placeholder="https://pi.example.ts.net"
							value={draft.address}
						/>
					</Field.Root>
					<Field.Root>
						<Field.Label>{t("token")}</Field.Label>
						<Input
							autoComplete="off"
							data-ideas-token-field
							maxLength={200}
							onValueChange={(value: string) => type({ token: value })}
							type="password"
							value={draft.token}
						/>
					</Field.Root>
					<div>
						<Button
							data-ideas-connect
							disabled={draft.address.trim() === "" || draft.token.trim() === ""}
							hierarchy="secondary"
							onClick={connect}
							pending={action.pending}
						>
							{t("connectAct")}
						</Button>
					</div>
				</Stack>
			) : (
				<div>
					<ConfirmPopover
						act={t("disconnect")}
						data={{ "data-ideas-disconnect": "" }}
						onConfirm={async (ctx) => {
							await manage.disconnect({}, ctx);
							onDraft(NO_DRAFT);
						}}
						text={t("disconnectHint")}
						title={t("disconnectTitle")}
						trigger={
							<Button hierarchy="tertiary" semantic="negative">
								{t("disconnect")}
							</Button>
						}
					/>
				</div>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

const linesOf = (text: string) =>
	text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");

/** Whose ideas go. They are kept only after the person has seen which those are. */
function Owners({
	held,
	draft: { owners: typed, would },
	onType,
}: {
	readonly held: Held;
	readonly draft: SyncDraft;
	readonly onType: (change: Partial<SyncDraft>) => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const action = useAction(held);
	const shown = useRef<HTMLDivElement>(null);
	const { owners } = held.data.sync;
	const text = typed ?? owners.join("\n");
	useEffect(() => {
		// The button that asked is gone: the focus goes to what it brought.
		if (would !== undefined) shown.current?.focus();
	}, [would]);
	if (manage === undefined) return null;
	const look = async () => {
		const result = await action.run((ctx) => manage.wouldShare({ owners: linesOf(text) }, ctx));
		if (result.kind === "done") onType({ would: result.value });
	};
	const share = async () => {
		if (would === undefined) return;
		const seen = would.ideas.map(({ idea }) => idea);
		const result = await action.run((ctx) => manage.share({ owners: [...would.owners], seen }, ctx));
		if (result.kind !== "done") return;
		onType({ would: undefined, owners: undefined });
	};
	return (
		<Stack align="stretch" gap="small">
			<Field.Root>
				<Field.Label>{t("owners")}</Field.Label>
				<TextArea
					data-ideas-owners
					disabled={would !== undefined}
					onValueChange={(value: string) => onType({ owners: value })}
					placeholder="github.com/name"
					rows={3}
					value={text}
				/>
			</Field.Root>
			<Secondary>{t("ownersHint")}</Secondary>
			{would === undefined ? (
				<div>
					<Button
						data-ideas-look
						disabled={linesOf(text).join("\n") === owners.join("\n")}
						onClick={look}
						pending={action.pending}
					>
						{t("look")}
					</Button>
				</div>
			) : (
				<Stack align="stretch" data-ideas-would gap="small">
					<div ref={shown} tabIndex={-1}>
						<Heading level={3}>{t("would", would.ideas.length)}</Heading>
					</div>
					{would.ideas.length === 0 ? null : (
						<div style={{ maxBlockSize: "20rem", overflowY: "auto" }}>
							<RowList>
								{would.ideas.map(({ idea, title, sources, by }) => (
									<ValueRow
										data={{ "data-ideas-would-go": title }}
										description={`${sources.map(place).join(", ") || t("noRepo")} · ${revealed(by)}`}
										key={idea}
										label={revealed(title)}
									/>
								))}
							</RowList>
						</div>
					)}
					<Secondary>{t("wouldHint")}</Secondary>
					<Stack direction="row" gap="small" wrap="wrap">
						<Button data-ideas-share onClick={share} pending={action.pending}>
							{t("share")}
						</Button>
						<Button disabled={action.pending} hierarchy="tertiary" onClick={() => onType({ would: undefined })}>
							{t("cancel")}
						</Button>
					</Stack>
				</Stack>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** What a person is making of two versions, and the revision of this one they began from. */
type Choice = {
	readonly title: string;
	readonly text: string;
	readonly repos: readonly string[];
	readonly revision: number;
};
const choiceOf = ({ title, text, sources, revision }: Idea): Choice => ({ title, text, repos: sources, revision });

/** The ideas that changed on both machines, each until the person chose. */
export function Conflicts({
	held,
	heading,
}: {
	readonly held: Held;
	/** Takes the focus when a row goes. */
	readonly heading: RefObject<HTMLElement | null>;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [shown, setShown] = useState<{ readonly conflict: Conflict; readonly choice: Choice }>();
	const { open, ended, conflicts } = held.data;
	const both = conflicts.flatMap((conflict) => {
		const idea = [...open, ...ended].find(({ idea: id }) => id === conflict.idea);
		return idea === undefined ? [] : [{ conflict, idea }];
	});
	const found = both.find(({ idea }) => idea.idea === shown?.conflict.idea);
	const begin = ({ conflict, idea }: (typeof both)[number]) => setShown({ conflict, choice: choiceOf(idea) });
	return (
		<>
			{both.length === 0 ? null : (
				<Stack align="stretch" data-ideas-conflicts gap="xSmall">
					<Heading level={2}>{t("conflicts")}</Heading>
					<RowList>
						{both.map((each) => (
							<ValueRow
								data={{ "data-ideas-conflict": each.idea.title }}
								description={t("conflictRow")}
								key={each.idea.idea}
								label={revealed(each.idea.title)}
								onChoose={() => {
									begin(each);
									sheet.open("conflict");
								}}
							/>
						))}
					</RowList>
				</Stack>
			)}
			{sheet.isOpen("conflict") ? (
				<SheetFrame onClose={sheet.close} title={found === undefined ? t("conflicts") : revealed(found.idea.title)}>
					{found === undefined || shown === undefined ? (
						<Secondary>{t("conflictGone")}</Secondary>
					) : (
						<Choose
							choice={shown.choice}
							// What the person was shown, also when the other machine says something else by now.
							conflict={shown.conflict}
							held={held}
							idea={found.idea}
							onAgain={() => begin(found)}
							onChoice={(choice) => setShown({ ...shown, choice })}
							onGone={() => {
								sheet.close();
								heading.current?.focus();
							}}
							stale={
								found.idea.revision !== shown.choice.revision ||
								JSON.stringify(found.conflict.theirs) !== JSON.stringify(shown.conflict.theirs)
							}
						/>
					)}
				</SheetFrame>
			) : null}
		</>
	);
}

function Choose({
	held,
	idea,
	conflict: { theirs },
	choice,
	stale,
	onChoice,
	onAgain,
	onGone,
}: {
	readonly held: Held;
	readonly idea: Idea;
	readonly conflict: Conflict;
	readonly choice: Choice;
	/** One of the two changed since the person began. */
	readonly stale: boolean;
	readonly onChoice: (choice: Choice) => void;
	readonly onAgain: () => void;
	readonly onGone: () => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const action = useAction(held);
	const peer = usePeer(held);
	const [armed, setArmed] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setArmed(true), ARM_AFTER);
		return () => clearTimeout(timer);
	}, []);
	const { title, text, repos, revision } = choice;
	const why = problem(title.trim(), trimmed(text));
	const named = (each: readonly string[]) => each.map(place).join(", ") || t("noRepo");
	const save = async () => {
		const draft = { title: title.trim(), text, sources: [...repos] };
		const result = await action.run((ctx) => manage!.settle({ idea: idea.idea, revision, ...draft, theirs }, ctx));
		if (result.kind === "done") onGone();
	};
	const use = (next: Omit<Choice, "revision">) => onChoice({ ...next, revision });
	return (
		<Stack align="stretch" data-ideas-choose gap="medium">
			<Secondary>{t("conflictHint", peer)}</Secondary>
			{[
				{ key: "here", name: t("versionHere"), title: idea.title, text: idea.text, repos: idea.sources },
				{ key: "there", name: t("versionThere", peer), ...theirs },
			].map((each) => (
				<Stack align="stretch" data-ideas-version={each.key} gap="xSmall" key={each.key}>
					<Heading level={3}>{each.name}</Heading>
					<div style={{ overflowWrap: "anywhere" }}>{revealed(each.title)}</div>
					<Secondary>{named(each.repos)}</Secondary>
					<div data-selectable style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
						{revealed(each.text)}
					</div>
					<div>
						<Button
							data-ideas-use={each.key}
							disabled={action.pending}
							hierarchy="secondary"
							onClick={() => use({ title: each.title, text: each.text, repos: each.repos })}
						>
							{t("useVersion")}
						</Button>
					</div>
				</Stack>
			))}
			<Heading level={3}>{t("keepVersion")}</Heading>
			<Field.Root>
				<Field.Label>{t("name")}</Field.Label>
				<Input
					data-ideas-choice-title
					maxLength={TITLE_MAX}
					onValueChange={(value: string) => use({ title: value, text, repos })}
					value={title}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("text")}</Field.Label>
				<TextArea
					data-ideas-choice-text
					maxLength={TEXT_MAX}
					onValueChange={(value: string) => use({ title, text: value, repos })}
					rows={8}
					value={text}
				/>
			</Field.Root>
			<Secondary>{named(repos)}</Secondary>
			<ErrorLine text={why ?? action.error} />
			{stale ? (
				<Stack align="stretch" gap="small">
					<ErrorLine text={t("conflictStale")} />
					<div>
						<Button data-ideas-conflict-again onClick={onAgain}>
							{t("conflictAgain")}
						</Button>
					</div>
				</Stack>
			) : (
				<div>
					<Button data-ideas-settle disabled={!armed || why !== undefined} onClick={save} pending={action.pending}>
						{t("settle")}
					</Button>
				</div>
			)}
		</Stack>
	);
}
