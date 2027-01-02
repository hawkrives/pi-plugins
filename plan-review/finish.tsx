// The end of a review: a word on the whole plan, exactly what goes to the agent, and the verdict.

import { Button, Field, Heading, SegmentedControl, Stack, TextArea } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorLine, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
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
	padding: "var(--semantic-dimension-space-padding-medium)",
};

/** What goes, in a scroller of its own: the verdict and its button stay in view below it, and cover none of it. */
const SCROLLS: CSSProperties = {
	maxBlockSize: "50dvh",
	overflowY: "auto",
	// Room for the ring of what has the focus, which the scroller would cut off.
	margin: "calc(-1 * var(--semantic-dimension-border-width-focus-halo))",
	padding: "var(--semantic-dimension-border-width-focus-halo)",
};
const ICON: CSSProperties = {
	blockSize: "var(--semantic-dimension-size-icon)",
	flexShrink: 0,
	inlineSize: "var(--semantic-dimension-size-icon)",
};
/** The verdict that is chosen: the control's own shade for it is hard to tell from the other's in some themes. */
const CHOSEN: CSSProperties = {
	background: "var(--semantic-color-background-fill-primary)",
	color: "var(--semantic-color-text-on-primary-fill)",
	gap: "var(--semantic-dimension-space-gap-x-small)",
};
const VERDICTS = [
	["approved", "approve"],
	["changes", "askChanges"],
] as const;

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
				<div style={SCROLLS}>
					<Stack align="stretch" gap="medium">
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
					</Stack>
				</div>
				{unadded ? <Secondary>{t("unadded")}</Secondary> : null}
				<Stack align="stretch" gap="xSmall">
					<SegmentedControl.Root
						aria-label={t("verdict")}
						onValueChange={([next]) => {
							if (next !== undefined) setVerdict(next);
						}}
						value={[verdict]}
					>
						{VERDICTS.map(([value, name]) => (
							<SegmentedControl.Item
								data-plan-verdict={value}
								key={value}
								style={value === verdict ? CHOSEN : undefined}
								value={value}
							>
								{value === verdict ? <CheckIcon aria-hidden style={ICON} /> : null}
								{t(name)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
					<Secondary>{t(hint)}</Secondary>
				</Stack>
				<Stack direction="row" gap="small" wrap="wrap">
					<Button data-plan-send onClick={send} pending={sending.pending}>
						{t("submit")}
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
