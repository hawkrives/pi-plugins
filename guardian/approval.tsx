// The card of a call that waits for a yes. From Guardian by Howaboua (MIT, `LICENSE`).

import { Button, CodeSnippet, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type ApprovalRequest, MAX_REASON } from "./contract.ts";
import { messages } from "./messages.ts";
import { runsShell } from "./shell.ts";

type Props = RequestFormProps<Static<typeof ApprovalRequest.input>, Static<typeof ApprovalRequest.answer>>;

export function ApprovalTitle({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	return runsShell(input.tool) ? t("runCommand") : t("run", input.tool);
}

export function ApprovalForm({ answer, canAnswer, failed, input, pending }: Props) {
	const { t } = useMessages(messages);
	// The checking model's words are a start: a person sends, changes or clears them.
	const [reason, setReason] = useState(input.because);
	return (
		<Stack align="stretch" gap="medium">
			<CodeSnippet>{input.call}</CodeSnippet>
			{input.because && !canAnswer ? <Text>{input.because}</Text> : null}
			{canAnswer ? (
				<Field.Root>
					<Field.Label>{t("whyNot")}</Field.Label>
					<TextArea
						data-guardian-reason
						maxLength={MAX_REASON}
						onValueChange={(value: string) => setReason(value)}
						rows={3}
						value={reason}
					/>
				</Field.Root>
			) : null}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			{canAnswer ? (
				<Stack direction="row" gap="small">
					<Button
						data-guardian-no
						disabled={pending}
						hierarchy="tertiary"
						onClick={() => void answer({ allow: false, reason })}
					>
						{t("no")}
					</Button>
					<Button data-guardian-yes onClick={() => void answer({ allow: true, reason: "" })} pending={pending}>
						{t("yes")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}
