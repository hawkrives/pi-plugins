// A tab of the reader: a field to open something, or the pull request, merge request, or issue it shows.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, plugin, useAction, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type FormEvent, useState } from "react";
import { LoadingStatus, NotReady, PageColumn, Secondary } from "../shared/page.tsx";
import { PullReader, type Repository } from "./contract.ts";
import { ItemView } from "./item.tsx";
import { messages } from "./messages.ts";
import { pullsPlugin } from "./plugin.ts";
import type { Reader } from "./reader.ts";
import { numbered, parseTyped, type Shown, shownOf, type Typed } from "./target.ts";

const NOTHING = [] as const;
/** What a person is typing. Pi draws a session anew when its page turns narrow or wide. */
const Typing = plugin(pullsPlugin.name).pageSlot<string>("typing", { initial: "" });

export function PullsView({ session, conversation, route }: SidePartProps<Shown>) {
	const { t } = useMessages(messages);
	const hold = useHeld(PullReader, {}, NOTHING);
	if (hold.kind !== "ready") return <NotReady holds={[hold]} loading={t("loading")} />;
	const reader = hold.held.plain;
	if (route.value !== undefined) {
		return (
			<ItemView
				conversation={conversation}
				key={route.value}
				reader={reader}
				session={session}
				url={`https://${route.value}`}
			/>
		);
	}
	return <Start conversation={conversation} onOpen={route.go} reader={reader} session={session} />;
}

/** A number, and the repositories it can be one of. */
type Choice = { readonly typed: Extract<Typed, { number: number }>; readonly among: readonly Repository[] };

function Start({
	session,
	conversation,
	reader,
	onOpen,
}: Pick<SidePartProps<Shown>, "session" | "conversation"> & {
	readonly reader: Reader;
	readonly onOpen: (shown: string) => void;
}) {
	const { t } = useMessages(messages);
	const location = useConversationLocation(session, conversation);
	const finding = useAction(reader);
	const [text, setText] = usePageSlot(Typing, session);
	const [problem, setProblem] = useState<"unknown" | "noRepository">();
	const [choice, setChoice] = useState<Choice>();
	const chosen = location.kind === "ready" ? location.chosen : null;
	const open = (shown: string) => {
		setText("");
		onOpen(shown);
	};
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setProblem(undefined);
		setChoice(undefined);
		const typed = parseTyped(text);
		if (typed === undefined) return setProblem("unknown");
		if ("ref" in typed) return open(shownOf(typed.ref));
		if (chosen === null) return setProblem("noRepository");
		const found = await finding.run((ctx) => reader.repositories(chosen, ctx));
		if (found.kind !== "done") return;
		const [first, ...more] = found.value;
		if (first === undefined) setProblem("noRepository");
		else if (more.length === 0) open(shownOf(numbered(first, typed)));
		else setChoice({ typed, among: found.value });
	};
	return (
		<PageColumn>
			<form data-pulls-start onSubmit={submit}>
				<Stack align="stretch" gap="medium">
					<Field.Root>
						<Field.Label>{t("what")}</Field.Label>
						<Input
							autoCapitalize="off"
							autoCorrect="off"
							data-pulls-field
							onValueChange={(value: string) => setText(value)}
							spellCheck={false}
							value={text}
						/>
					</Field.Root>
					<Secondary>{t("how")}</Secondary>
					<Stack direction="row" gap="small">
						<Button data-pulls-open disabled={text.trim() === ""} pending={finding.pending} type="submit">
							{t("open")}
						</Button>
					</Stack>
					<LoadingStatus label={finding.pending ? t("finding") : undefined} />
					{choice === undefined ? null : (
						<Stack align="stretch" data-pulls-which gap="small">
							<div>{t("which", choice.typed.number)}</div>
							<Stack direction="row" gap="small" wrap="wrap">
								{choice.among.map((each) => (
									<Button
										hierarchy="secondary"
										key={`${each.host}/${each.project}`}
										onClick={() => open(shownOf(numbered(each, choice.typed)))}
									>
										{each.name}
									</Button>
								))}
							</Stack>
						</Stack>
					)}
					<ErrorLine text={problem === undefined ? finding.error : t(problem)} />
				</Stack>
			</form>
		</PageColumn>
	);
}
