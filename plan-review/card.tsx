// The transcript's card of a plan that was handed over: it opens the review again.

import { FileCard, IconButton } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import { OpenInFullIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ToolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { Submitted } from "./contract.ts";
import { PlanPane } from "./contract.web.ts";
import { PlanReviewIcon } from "./icon.tsx";
import { messages } from "./messages.ts";

const submittedIn = (value: JsonValue | null | undefined): Submitted | undefined =>
	value != null && checkValue(Submitted, value) === undefined ? (value as Submitted) : undefined;

/** The plan `call` handed over: from its details, or from its subject once its script has ended. */
const submittedBy = (call: CardCall & { readonly details?: JsonValue }) =>
	submittedIn(call.details) ?? submittedIn(call.subject);

const label = (call: CardCall) => {
	const name = submittedBy(call)?.name;
	return name === undefined
		? { kind: "tool" as const, verb: messages.message("cardSubmit") }
		: { kind: "tool" as const, verb: messages.message("cardSubmitted", name), object: name };
};

export const SUBMIT_CARD: ToolCard = {
	describe: label,
	running: () => ({ kind: "tool", verb: messages.message("cardSubmitting") }),
	summary: (count) => ({ message: messages.message("cardPlans", count), count }),
	hasResult: (call) => submittedBy(call) !== undefined,
	result: ({ call }) => <Card submitted={submittedBy(call)} />,
	callDetail: ({ call }) => <Card submitted={submittedBy(call)} />,
	standalone: true,
	item: ({ call }) => <Card submitted={submittedBy(call)} />,
};

function Card({ submitted }: { readonly submitted: Submitted | undefined }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	if (submitted === undefined) return null;
	const { plan, name, round } = submitted;
	const open = () => side?.open(PlanPane, plan);
	return (
		<FileCard.Root data-plan-card style={{ flex: "1 1 auto", maxInlineSize: "none", minInlineSize: 0 }}>
			<FileCard.Icon>
				<PlanReviewIcon />
			</FileCard.Icon>
			{side === undefined ? (
				<FileCard.Title>{name}</FileCard.Title>
			) : (
				<FileCard.Title render={<button onClick={open} type="button" />}>{name}</FileCard.Title>
			)}
			<FileCard.Description>{t("cardVersion", round)}</FileCard.Description>
			{side === undefined ? null : (
				<FileCard.Actions>
					<IconButton aria-label={t("open", name)} data-plan-card-open hierarchy="tertiary" onClick={open}>
						<OpenInFullIcon />
					</IconButton>
				</FileCard.Actions>
			)}
		</FileCard.Root>
	);
}
