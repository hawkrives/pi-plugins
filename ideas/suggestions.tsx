// What is suggested of the ideas, at the top of their page: each read in full in a sheet, with what backs it, then
// accepted or turned down.

import { Button, Field, Heading, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	SheetFrame,
	type ThingViewProps,
	useAction,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useState } from "react";
import { READING, Secondary } from "../shared/page.tsx";
import { type Idea, type IdeasKind, type Suggestion, TEXT_MAX, TITLE_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { ARM_AFTER, place, problem, revealed, trimmed } from "./own.ts";

type Held = ThingViewProps<typeof IdeasKind, readonly ["open", "ended", "suggestions"]>["held"];
type Draft = { readonly title: string; readonly text: string };

const NAMES = {
	done: "suggestDone",
	trim: "suggestTrim",
	merge: "suggestMerge",
	clarify: "suggestClarify",
	obsolete: "suggestObsolete",
} as const;
const nameOf = ({ kind, text }: Suggestion) => (kind === "merge" && text === "" ? "suggestCovered" : NAMES[kind]);
/** What a yes does, where that isn't the kind's own name. */
const YES = { done: "markDone", trim: "trim", merge: "merge", clarify: "clarify", obsolete: "drop" } as const;

export function Suggestions({
	held,
	heading,
}: {
	readonly held: Held;
	/** Takes the focus when a suggestion's row goes. */
	readonly heading: RefObject<HTMLElement | null>;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [shown, setShown] = useState("");
	/** Kept here, not in the sheet: a window that changes its width draws the sheet anew. */
	const [draft, setDraft] = useState<Draft>({ title: "", text: "" });
	const { open, ended, suggestions } = held.data;
	const titles = ({ ideas }: Suggestion) =>
		ideas.map((id) => revealed([...open, ...ended].find(({ idea }) => idea === id)?.title ?? "…")).join(" · ");
	const found = suggestions.find(({ suggestion }) => suggestion === shown);
	return (
		<>
			{suggestions.length === 0 ? null : (
				<Stack align="stretch" data-ideas-suggestions gap="xSmall">
					<Heading level={2}>{t("suggestions")}</Heading>
					<RowList>
						{suggestions.map((each) => (
							<ValueRow
								data={{ "data-ideas-suggestion": each.kind }}
								description={titles(each)}
								key={each.suggestion}
								label={t(nameOf(each))}
								onChoose={() => {
									setShown(each.suggestion);
									setDraft({ title: each.title, text: each.text });
									sheet.open("suggestion");
								}}
							/>
						))}
					</RowList>
				</Stack>
			)}
			{sheet.isOpen("suggestion") ? (
				<SheetFrame onClose={sheet.close} title={found === undefined ? t("suggestions") : t(nameOf(found))}>
					{found === undefined ? (
						<Secondary>{t("suggestionGone")}</Secondary>
					) : (
						<One
							draft={draft}
							held={held}
							key={found.suggestion}
							onDraft={setDraft}
							onGone={() => {
								sheet.close();
								heading.current?.focus();
							}}
							suggestion={found}
						/>
					)}
				</SheetFrame>
			) : null}
		</>
	);
}

function One({
	held,
	suggestion,
	draft,
	onDraft,
	onGone,
}: {
	readonly held: Held;
	readonly suggestion: Suggestion;
	readonly draft: Draft;
	readonly onDraft: (draft: Draft) => void;
	/** It was answered. */
	readonly onGone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const manage = held.can.manage;
	const [armed, setArmed] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setArmed(true), ARM_AFTER);
		return () => clearTimeout(timer);
	}, []);
	const { suggestion: id, kind, keep, text, why, evidence } = suggestion;
	const all = [...held.data.open, ...held.data.ended];
	const ideas = suggestion.ideas.flatMap((each) => all.find(({ idea }) => idea === each) ?? []);
	const writes = text !== "";
	const wrong = writes ? problem(draft.title.trim(), trimmed(draft.text)) : undefined;
	const answer = async (accept: boolean) => {
		const result = await action.run((ctx) =>
			accept ? manage!.accept({ suggestion: id, ...draft }, ctx) : manage!.decline({ suggestion: id }, ctx),
		);
		if (result.kind === "done") onGone();
	};
	return (
		<Stack align="stretch" data-ideas-suggested gap="medium">
			<div data-selectable style={READING}>
				{revealed(why)}
			</div>
			{evidence.length === 0 ? null : (
				<Stack align="stretch" data-ideas-evidence gap="small">
					<Heading level={3}>{t(kind === "obsolete" ? "offMain" : "onMain")}</Heading>
					{evidence.map(({ part, source, path, quote }) => (
						<div key={`${part}\n${path}\n${quote}`}>
							<div style={READING}>{revealed(part)}</div>
							<div data-selectable style={READING}>
								“{revealed(quote)}”
							</div>
							<Secondary>{`${place(source)}/${revealed(path)}`}</Secondary>
						</div>
					))}
				</Stack>
			)}
			{ideas.map((idea) => (
				<Before
					key={idea.idea}
					label={kind === "merge" ? t(idea.idea === keep ? "stays" : "ends") : ""}
					{...{ idea }}
				/>
			))}
			{writes ? (
				<Stack align="stretch" gap="small">
					<Heading level={3}>{t("proposed")}</Heading>
					<Field.Root>
						<Field.Label>{t("name")}</Field.Label>
						<Input
							data-ideas-suggested-title
							maxLength={TITLE_MAX}
							onValueChange={(value: string) => onDraft({ ...draft, title: value })}
							value={draft.title}
						/>
					</Field.Root>
					<Field.Root>
						<Field.Label>{t("text")}</Field.Label>
						<TextArea
							data-ideas-suggested-text
							maxLength={TEXT_MAX}
							onValueChange={(value: string) => onDraft({ ...draft, text: value })}
							rows={8}
							value={draft.text}
						/>
					</Field.Root>
				</Stack>
			) : null}
			<ErrorLine text={wrong ?? action.error} />
			{manage === undefined ? null : (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button
						data-ideas-accept
						disabled={!armed || wrong !== undefined}
						onClick={() => void answer(true)}
						pending={action.pending}
					>
						{t(YES[kind])}
					</Button>
					<Button
						data-ideas-decline
						disabled={!armed || action.pending}
						hierarchy="tertiary"
						onClick={() => void answer(false)}
					>
						{t("keepAsIs")}
					</Button>
				</Stack>
			)}
			{kind === "obsolete" ? <Secondary>{t("endDropped")}</Secondary> : null}
			<Secondary>{t("keepHint")}</Secondary>
		</Stack>
	);
}

/** An idea as it is now. */
function Before({ idea, label }: { readonly idea: Idea; readonly label: string }) {
	return (
		<Stack align="stretch" gap="xSmall">
			<Heading level={3} style={{ overflowWrap: "anywhere" }}>
				{label === "" ? revealed(idea.title) : `${label}: ${revealed(idea.title)}`}
			</Heading>
			<div data-selectable style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
				{revealed(idea.text)}
			</div>
		</Stack>
	);
}
