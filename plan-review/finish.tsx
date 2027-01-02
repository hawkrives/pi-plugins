// The end of a review: the verdict, a word on the whole plan, and exactly what goes to the agent.

import { Button, Field, Heading, SegmentedControl, Stack, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import { Secondary } from "../shared/page.tsx";
import { type Note, type Plan, TEXT_MAX } from "./contract.ts";
import type { HeldReview } from "./contract.web.ts";
import { CODE } from "./look.ts";
import { messages } from "./messages.ts";
import { hasNotes, reviewOf, reviewText, type Verdict } from "./review.ts";
import { ReviewBody } from "./sent.tsx";

const FRAMED: CSSProperties = {
	border: "var(--semantic-dimension-border-width-default) solid var(--semantic-color-border-secondary)",
	borderRadius: "var(--semantic-dimension-radius-medium)",
	maxBlockSize: "40vh",
	overflowY: "auto",
	padding: "var(--semantic-dimension-space-padding-medium)",
};

export function FinishSheet({
	review,
	plan,
	notes,
	unadded,
	whole,
	onWhole,
	onClose,
	onSent,
}: {
	readonly review: HeldReview;
	readonly plan: Plan;
	readonly notes: readonly Note[];
	/** Whether a comment is still being written. */
	readonly unadded: boolean;
	readonly whole: string;
	readonly onWhole: (whole: string) => void;
	readonly onClose: () => void;
	readonly onSent: () => void;
}) {
	const { t } = useMessages(messages);
	const sending = useAction(review);
	const [verdict, setVerdict] = useState<Verdict>(notes.length > 0 ? "changes" : "approved");
	/** The version the person read before they came here: a newer one that comes in meanwhile isn't what they judge. */
	const [round] = useState(plan.round);
	const sent = reviewOf({ ...plan, round }, { verdict, whole, notes });
	const seen = reviewText(sent);
	const send = async () => {
		const args = { plan: plan.plan, round, verdict, whole, seen };
		const result = await sending.run((ctx) => review.send(args, ctx));
		if (result.kind === "done") onSent();
	};
	const hint = verdict === "changes" ? "changesHint" : hasNotes(sent) ? "approveNotesHint" : "approveHint";
	return (
		<SheetFrame onClose={onClose} title={t("finish")}>
			<Stack align="stretch" gap="medium">
				<Stack align="stretch" gap="xSmall">
					<SegmentedControl.Root
						aria-label={t("verdict")}
						onValueChange={([next]) => {
							if (next !== undefined) setVerdict(next);
						}}
						value={[verdict]}
					>
						<SegmentedControl.Item data-plan-verdict="approved" value="approved">
							{t("approve")}
						</SegmentedControl.Item>
						<SegmentedControl.Item data-plan-verdict="changes" value="changes">
							{t("askChanges")}
						</SegmentedControl.Item>
					</SegmentedControl.Root>
					<Secondary>{t(hint)}</Secondary>
				</Stack>
				<Field.Root>
					<Field.Label>{t("whole")}</Field.Label>
					<TextArea
						data-plan-whole
						maxLength={TEXT_MAX}
						onValueChange={(value: string) => onWhole(value)}
						rows={3}
						value={whole}
					/>
				</Field.Root>
				<Stack align="stretch" gap="xSmall">
					<Heading level={3}>{t("sends")}</Heading>
					<div data-plan-preview style={FRAMED}>
						<ReviewBody review={sent} />
					</div>
					<details data-plan-exact>
						<summary>{t("exact")}</summary>
						<pre style={{ ...CODE, ...FRAMED }}>{seen}</pre>
					</details>
				</Stack>
				{unadded ? <Secondary>{t("unadded")}</Secondary> : null}
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-plan-send onClick={send} pending={sending.pending}>
						{t("send")}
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
