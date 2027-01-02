// Sends the agent a part of what the pane shows, after the person has seen exactly what goes.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, ErrorLine, SheetFrame, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { READING, Secondary } from "../shared/page.tsx";
import { type Excerpt, messageOf } from "./excerpt.ts";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";

const NOTHING = [] as const;
const TEXT_MAX = 20_000;
const NOTE_MAX = 8000;

type Sender = Access<typeof AgentConversation, "send">;

/** What sends to the conversation beside the pane; none: the reader may not. */
export function useSender(session: SessionId, conversation: ConversationKey): Sender | undefined {
	const hold = useHeld(AgentConversation, { session, conversation }, NOTHING);
	return hold.kind === "ready" ? hold.held.can.send : undefined;
}

export function SendSheet({
	sender,
	excerpt,
	onClose,
}: {
	readonly sender: Sender;
	readonly excerpt: Excerpt;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const sending = useAction(sender);
	const [note, setNote] = useState("");
	// One message per sheet, so that a second try after a lost answer arrives once.
	const [requestId] = useState(uuidv7);
	const cut = excerpt.text.length > TEXT_MAX;
	const message = messageOf({ ...excerpt, text: excerpt.text.slice(0, TEXT_MAX).toWellFormed() }, note);
	const send = async () => {
		const result = await sending.run((ctx) =>
			sender.submit({ requestId, parts: [message], whenBusy: "followUp" }, ctx),
		);
		if (result.kind === "done") onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={t("send")}>
			<Stack align="stretch" data-pulls-sheet gap="medium">
				<Field.Root>
					<Field.Label>{t("note")}</Field.Label>
					<TextArea
						data-pulls-note
						maxLength={NOTE_MAX}
						onValueChange={(value: string) => setNote(value)}
						rows={3}
						value={note}
					/>
				</Field.Root>
				<Stack align="stretch" gap="xSmall">
					<Secondary>{t("sendHint")}</Secondary>
					<pre className={styles.message} data-pulls-message style={READING}>
						{message}
					</pre>
					{cut ? <Secondary>{t("cutExcerpt")}</Secondary> : null}
					{excerpt.text === "" ? <Secondary>{t("selectHint")}</Secondary> : null}
				</Stack>
				<Stack direction="row" gap="small">
					<Button data-pulls-send-it onClick={send} pending={sending.pending}>
						{t("sendIt")}
					</Button>
					<Button disabled={sending.pending} hierarchy="tertiary" onClick={onClose}>
						{t("cancel")}
					</Button>
				</Stack>
				<ErrorLine text={sending.error} />
			</Stack>
		</SheetFrame>
	);
}
