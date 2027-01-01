// What finishing a task would leave behind or delete, as a person reads it before they choose.

import { Button, Stack } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { Fragment } from "react";
import { SELECTABLE } from "../shared/page.tsx";
import { blocks, type FinishReport, leftBy } from "./contract.ts";
import { messages } from "./messages.ts";

/** What finishing leaves behind, and the choice: the review of what is lost stands in for a confirmation. */
export function Left({
	report,
	canAnswer = true,
	later,
	pending,
	onFinish,
	onCancel,
}: {
	readonly report: FinishReport;
	/** Left out: the choice shows. */
	readonly canAnswer?: boolean;
	/** The other choice's words; left out: Cancel. */
	readonly later?: string;
	readonly pending: boolean;
	readonly onFinish: (accepted: string[]) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const left = leftBy(report);
	const clean = !blocks(report);
	const deleted =
		report.others.length > 0 ||
		report.repos.some((repo) => repo.untracked?.length || repo.ignored?.length || repo.nested?.length);
	return (
		<Stack align="stretch" data-tasks-report gap="medium">
			<div>{t(clean ? "safe" : "unsafe")}</div>
			{report.repos.map(({ name, state, details }) =>
				state === "clean" || details.length === 0 ? null : (
					<Details key={name} lines={details} title={t(state === "untracked" ? "unpushed" : state, name)} />
				),
			)}
			{deleted ? <strong>{t("deleted")}</strong> : null}
			{report.repos.map(({ name, untracked = [], ignored = [], nested = [] }) => (
				<Fragment key={name}>
					{nested.length === 0 ? null : <Details lines={nested} title={t("nested", name)} />}
					{untracked.length === 0 ? null : <Details lines={untracked} title={t("untracked", name)} />}
					{ignored.length === 0 ? null : <Details lines={ignored} title={t("ignored", name)} />}
				</Fragment>
			))}
			{report.others.length === 0 ? null : <Details lines={report.others} title={t("others")} />}
			{canAnswer ? (
				<Stack direction="row" gap="small" wrap="wrap">
					<Button
						data-tasks-finish
						hierarchy="secondary"
						onClick={() => onFinish(left)}
						pending={pending}
						semantic={clean ? "neutral" : "negative"}
					>
						{t(clean ? "finishNow" : "discard")}
					</Button>
					<Button disabled={pending} hierarchy="tertiary" onClick={onCancel}>
						{later ?? t("cancel")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

export function Details({ title, lines }: { readonly title: string; readonly lines: readonly string[] }) {
	return (
		<div data-selectable style={SELECTABLE}>
			<div>{title}</div>
			<ul
				style={{ overflowWrap: "anywhere", paddingInlineStart: "var(--semantic-dimension-space-padding-x-large)" }}
			>
				{lines.map((line) => (
					<li key={line}>{line}</li>
				))}
			</ul>
		</div>
	);
}
