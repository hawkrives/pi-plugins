// A row that shows one checking model and lets a person pick another. From Guardian by Howaboua (MIT, `LICENSE`).

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChoiceRow,
	EditIcon,
	ErrorLine,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useMessages,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import type { ReviewerModel } from "./contract.ts";
import { messages } from "./messages.ts";

export function ModelRow({
	label,
	note,
	without,
	model,
	save,
	workspace,
}: {
	readonly label: string;
	readonly note: string;
	/** What it means to pick no model. */
	readonly without: string;
	readonly model: ReviewerModel | null;
	readonly save: ((model: ReviewerModel | null, ctx: Context) => Promise<unknown>) | undefined;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const action = useAction();
	const place = useWorkspace(workspace, ["info"]);
	const inSession = place.kind === "ready" && place.held.data.info.kind === SessionWorkspace.name;
	const offered = useSessionModels(place.kind === "ready" ? workspace : undefined, inSession ? "own" : "new");
	const rows = offered.kind === "ready" ? offered.rows : undefined;
	const provider = rows?.find((row) => row.provider === model?.provider);
	const value = model === null ? without : `${model.model}${provider === undefined ? "" : ` (${provider.name})`}`;
	const choose = (next: ReviewerModel | null, close: () => void) => {
		close();
		void action.run((ctx) => save?.(next, ctx) ?? Promise.resolve());
	};
	return (
		<>
			<RowList>
				<ValueRow label={label} value={value} {...(save === undefined ? {} : { onChoose: () => setOpen(true) })} />
			</RowList>
			<RowNote>{note}</RowNote>
			<ErrorLine text={action.error} />
			{open ? (
				<RowSheet Icon={EditIcon} line={value} onClose={() => setOpen(false)} title={label}>
					{({ close }) => (
						<>
							<RowList>
								<ChoiceRow
									current={model === null}
									Icon={undefined}
									name={without}
									onChoose={() => choose(null, close)}
								/>
							</RowList>
							{offered.kind === "failed" || offered.kind === "unavailable" ? (
								<ErrorLine text={t("modelsUnavailable")} />
							) : (
								<RowList>
									<ModelPicker
										models={rows}
										onChange={(next) => choose({ provider: next.provider, model: next.model }, close)}
										value={null}
										variant="rows"
									/>
								</RowList>
							)}
						</>
					)}
				</RowSheet>
			) : null}
		</>
	);
}
