// What Dreaming asks about ideas that are still rough: a person answers what they like, in their own words, or leaves
// the idea as it is.

import { Button, Field, Heading, Stack, TextArea } from "@earendil-works/elanor-react";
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
import { type RefObject, useState } from "react";
import { READING, Secondary } from "../shared/page.tsx";
import { ANSWER_MAX, type IdeasKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { revealed } from "./own.ts";

type Held = ThingViewProps<typeof IdeasKind, readonly ["open", "questions"]>["held"];

export function Questions({
	held,
	heading,
}: {
	readonly held: Held;
	/** Takes the focus when a row goes. */
	readonly heading: RefObject<HTMLElement | null>;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(held);
	const manage = held.can.manage;
	const { open, questions } = held.data;
	const [shown, setShown] = useState("");
	/** Kept here, not in the sheet: a window that changes its width draws the sheet anew. */
	const [answers, setAnswers] = useState<readonly string[]>([]);
	const asked = questions.find(({ idea }) => idea === shown);
	const ideaOf = (id: string) => open.find(({ idea }) => idea === id);
	const gone = () => {
		sheet.close();
		heading.current?.focus();
	};
	const send = async () => {
		const result = await action.run((ctx) => manage!.answer({ idea: shown, answers: [...answers] }, ctx));
		if (result.kind === "done") gone();
	};
	const leave = async () => {
		const result = await action.run((ctx) => manage!.leaveRough({ idea: shown }, ctx));
		if (result.kind === "done") gone();
	};
	const write = (at: number, value: string) => setAnswers(answers.map((each, index) => (index === at ? value : each)));
	return (
		<>
			{questions.length === 0 ? null : (
				<Stack align="stretch" data-ideas-questions gap="xSmall">
					<Heading level={2}>{t("questions")}</Heading>
					<RowList>
						{questions.map((each) => (
							<ValueRow
								data={{ "data-ideas-question": ideaOf(each.idea)?.title ?? "" }}
								description={t("questionCount", each.questions.length)}
								key={each.idea}
								label={revealed(ideaOf(each.idea)?.title ?? "…")}
								onChoose={() => {
									setShown(each.idea);
									setAnswers(each.questions.map(() => ""));
									sheet.open("questions");
								}}
							/>
						))}
					</RowList>
				</Stack>
			)}
			{sheet.isOpen("questions") ? (
				<SheetFrame onClose={sheet.close} title={revealed(ideaOf(shown)?.title ?? t("questions"))}>
					{asked === undefined ? (
						<Secondary>{t("questionsGone")}</Secondary>
					) : (
						<Stack align="stretch" data-ideas-asked gap="medium">
							<div data-selectable style={{ ...READING, maxBlockSize: "16rem", overflowY: "auto" }}>
								{revealed(ideaOf(shown)?.text ?? "")}
							</div>
							{asked.questions.map(({ question, options }, at) => (
								<Field.Root key={question}>
									<Field.Label>{revealed(question)}</Field.Label>
									{options.length === 0 ? null : (
										<Stack direction="row" gap="small" wrap="wrap">
											{options.map((option) => (
												<Button
													data-ideas-option
													hierarchy="secondary"
													key={option}
													onClick={() => write(at, option)}
												>
													{revealed(option)}
												</Button>
											))}
										</Stack>
									)}
									<TextArea
										data-ideas-answer={at}
										maxLength={ANSWER_MAX}
										onValueChange={(value: string) => write(at, value)}
										rows={2}
										value={answers[at] ?? ""}
									/>
								</Field.Root>
							))}
							<Secondary>{t("questionsHint")}</Secondary>
							<ErrorLine text={action.error} />
							{manage === undefined ? null : (
								<Stack direction="row" gap="small" wrap="wrap">
									<Button
										data-ideas-send-answers
										disabled={answers.every((each) => each.trim() === "")}
										onClick={() => void send()}
										pending={action.pending}
									>
										{t("sendAnswers")}
									</Button>
									<Button
										data-ideas-leave-rough
										disabled={action.pending}
										hierarchy="tertiary"
										onClick={() => void leave()}
									>
										{t("leaveRough")}
									</Button>
								</Stack>
							)}
						</Stack>
					)}
				</SheetFrame>
			) : null}
		</>
	);
}
