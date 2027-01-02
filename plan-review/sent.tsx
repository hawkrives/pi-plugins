// A review as people read it: before it goes, and in the transcript as its person's message.

import { Stack } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { CSSProperties } from "react";
import { READING, Secondary } from "../shared/page.tsx";
import { messages } from "./messages.ts";
import { hasNotes, type Review } from "./review.ts";

/** A plan's own words, set off from what is said of them. */
const QUOTE: CSSProperties = {
	...READING,
	borderInlineStart: "var(--semantic-dimension-border-width-medium) solid var(--semantic-color-border-secondary)",
	color: "var(--semantic-color-text-secondary)",
	paddingInlineStart: "var(--semantic-dimension-space-padding-small)",
};
/** The most lines and characters of a quote that are shown: the agent gets all of it. */
const SHOWN_LINES = 6;
const SHOWN = 400;

export function Quote({ text }: { readonly text: string }) {
	const cut = text.split("\n").slice(0, SHOWN_LINES).join("\n").slice(0, SHOWN);
	return <div style={QUOTE}>{cut.length < text.length ? `${cut}…` : cut}</div>;
}

export function ReviewBody({ review }: { readonly review: Review }) {
	const { t } = useMessages(messages);
	const verdict =
		review.verdict === "changes" ? "verdictChanges" : hasNotes(review) ? "verdictApprovedNotes" : "verdictApproved";
	return (
		<Stack align="stretch" gap="small">
			<div>
				<strong>{t(verdict)}</strong>
				<Secondary>{`${review.name} · ${t("round", review.round)}`}</Secondary>
			</div>
			{review.whole === "" ? null : <div style={READING}>{review.whole}</div>}
			{review.notes.map(({ round, changed, start, end, quote, words, text }) => (
				<Stack align="stretch" gap="xSmall" key={`${round}:${start}-${end}:${words}:${text}`}>
					<Secondary>{changed ? t("onOld", start, end, round) : t("on", start, end)}</Secondary>
					<Quote text={words === "" ? quote : words} />
					<div style={READING}>{text}</div>
				</Stack>
			))}
		</Stack>
	);
}

export function SentReview({ entry }: EntryRendererProps<Review>) {
	return (
		<div data-plan-sent>
			<ReviewBody review={entry.data} />
		</div>
	);
}
