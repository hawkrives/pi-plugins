// A Guardian's settings: its rules and, once one has a model check calls, the models. From Guardian by Howaboua (MIT,
// `LICENSE`).

import { Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AddIcon,
	PolicyIcon,
	RowList,
	RowNote,
	RowSheet,
	type ThingSettingsProps,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { GuardianKind, Reviewers } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelRow } from "./model-row.tsx";
import { type Draft, draftOf, RuleEditor } from "./rule-editor.tsx";
import type { Rule } from "./rules.ts";

export function GuardianSettings({ held, readOnly, workspace }: ThingSettingsProps<typeof GuardianKind>) {
	const { t } = useMessages(messages);
	const { configure } = held.can;
	const rules = useWatch(configure?.rules);
	const reviewers = useWatch(configure?.reviewers);
	const [edit, setEdit] = useState<{ base: readonly Rule[]; rule?: Rule; draft: Draft }>();
	if (configure === undefined || rules === undefined || reviewers === undefined) return null;
	const save = (next: Rule[], ctx: Context) => configure.setRules({ rules: next }, ctx);
	const saver = (which: keyof Reviewers) =>
		readOnly
			? undefined
			: (model: Reviewers[typeof which], ctx: Context) =>
					configure.setReviewers({ reviewers: { ...reviewers, [which]: model } }, ctx);
	return (
		<Stack align="stretch" gap="xxSmall">
			<RowNote>{t(rules.length > 0 ? "intro" : "empty")}</RowNote>
			<RowList>
				{rules.map((rule) => (
					<ValueRow
						description={rule.pattern || t("anything")}
						key={rule.id}
						label={rule.tool || t("shell")}
						value={t(rule.action)}
						{...(readOnly ? {} : { onChoose: () => setEdit({ base: rules, rule, draft: draftOf(rule) }) })}
					/>
				))}
				{readOnly ? null : (
					<ActionRow
						Icon={AddIcon}
						label={t("add")}
						onChoose={() => setEdit({ base: rules, draft: draftOf(undefined) })}
					/>
				)}
			</RowList>
			{rules.some(({ action }) => action === "review") ? (
				<>
					<ModelRow
						label={t("first")}
						model={reviewers.first}
						note={t("firstNote")}
						save={saver("first")}
						without={t("sessionModel")}
						workspace={workspace}
					/>
					<ModelRow
						label={t("second")}
						model={reviewers.second}
						note={t("secondNote")}
						save={saver("second")}
						without={t("none")}
						workspace={workspace}
					/>
				</>
			) : null}
			{edit !== undefined && !readOnly ? (
				<RowSheet
					Icon={PolicyIcon}
					line={null}
					onClose={() => setEdit(undefined)}
					title={t(edit.rule === undefined ? "add" : "edit")}
				>
					{({ close }) => (
						<RuleEditor
							close={close}
							draft={edit.draft}
							onDraft={(draft) => setEdit({ ...edit, draft })}
							rule={edit.rule}
							rules={rules}
							save={save}
							stale={rules !== edit.base}
						/>
					)}
				</RowSheet>
			) : null}
		</Stack>
	);
}
