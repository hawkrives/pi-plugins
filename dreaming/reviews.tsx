// The Dreaming page's part about the ideas: which clones' ideas are reviewed, a review or a preview by hand, and what
// the last ones found.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import { type IdOf, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	RowList,
	SwitchRow,
	type ThingViewProps,
	useAction,
	useHeld,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { ClonePicker, READING, SELECTABLE, Secondary } from "../shared/page.tsx";
import { type FoundRepo, TasksHome, TasksKind } from "../tasks/contract.ts";
import type { DreamingKind, ReviewRecord, Settings } from "./contract.ts";
import { messages } from "./messages.ts";
import { Dropped, Spent, when } from "./parts.tsx";

const HOME_READ = ["thing"] as const;
const NOTHING = [] as const;

type Held = ThingViewProps<typeof DreamingKind, readonly ["settings", "board"]>["held"];
type Tasks = ThingViewProps<typeof TasksKind, typeof NOTHING>["held"];
type Review = Settings["review"];
type Picking = { readonly picked: readonly string[]; readonly onChange: (picked: readonly string[]) => void };

/** The review's settings, a part of the page's form. */
export function ReviewSettings({
	review,
	onChange,
}: {
	readonly review: Review;
	readonly onChange: (review: Review) => void;
}) {
	const { t } = useMessages(messages);
	const now = { ...review, repos: [...review.repos] };
	return (
		<Stack align="stretch" data-dreaming-review-settings gap="small">
			<Heading level={2}>{t("ideas")}</Heading>
			<RowList>
				<SwitchRow
					checked={review.on}
					data={{ "data-dreaming-review-on": "" }}
					label={t("ideasOn")}
					onChange={(on) => onChange({ ...now, on })}
				/>
				<SwitchRow
					checked={review.clarify}
					data={{ "data-dreaming-clarify": "" }}
					description={t("clarifyHint")}
					label={t("clarify")}
					onChange={(clarify) => onChange({ ...now, clarify })}
				/>
				<CheckRow
					checked={review.loose}
					data={{ "data-dreaming-review-loose": "" }}
					description={t("looseHint")}
					label={t("loose")}
					onChange={(loose) => onChange({ ...now, loose })}
				/>
			</RowList>
			<Clones onChange={(repos) => onChange({ ...now, repos: [...repos] })} picked={review.repos} />
		</Stack>
	);
}

/** The clones that tasks can use: an idea is for some of those. */
function Clones(picking: Picking) {
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), NOTHING);
	if (tasks.kind === "ready") return <FoundClones tasks={tasks.held} {...picking} />;
	return <ErrorLine text={home.kind === "failed" ? home.error : tasks.kind === "failed" ? tasks.error : undefined} />;
}

function FoundClones({ tasks, picked, onChange }: Picking & { readonly tasks: Tasks }) {
	const { t } = useMessages(messages);
	const finding = useAction(tasks);
	const [found, setFound] = useState<readonly FoundRepo[]>();
	const look = useEffectEvent(async () => {
		const manage = tasks.can.manage;
		if (manage === undefined) return;
		const result = await finding.run((ctx) => manage.repos({}, ctx));
		if (result.kind === "done") setFound(result.value);
	});
	useEffect(() => {
		void look();
	}, []);
	// A clone that has moved stays listed, so that it can be unticked.
	const all = found && [
		...found,
		...picked
			.filter((path) => !found.some((repo) => repo.path === path))
			.map((path) => ({ name: path.slice(path.lastIndexOf("/") + 1), path })),
	];
	return (
		<ClonePicker
			clearLabel={t("clearFilter")}
			clones={all}
			error={finding.error}
			filterLabel={t("filter")}
			label={t("ideasRepos")}
			loading={t("looking")}
			mark="data-dreaming-review-repo"
			none={t("noRepos")}
			onChange={onChange}
			picked={picked}
		/>
	);
}

/** A review by hand, and what the last ones found. */
export function Reviews({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const running = useAction(held);
	const { settings, board } = held.data;
	const manage = held.can.manage;
	const now = board.running || board.requested;
	const run = (preview: boolean) =>
		manage === undefined ? undefined : void running.run((ctx) => manage.review({ preview }, ctx));
	const disabled = settings.model === null || now !== "";
	return (
		<Stack align="stretch" data-dreaming-reviews gap="medium">
			<Secondary>{t("ideasHint")}</Secondary>
			<Stack direction="row" gap="small" wrap="wrap">
				<Button data-dreaming-review disabled={disabled} hierarchy="secondary" onClick={() => run(false)}>
					{t("review")}
				</Button>
				<Button data-dreaming-review-preview disabled={disabled} hierarchy="tertiary" onClick={() => run(true)}>
					{t("preview")}
				</Button>
			</Stack>
			<output>
				<Secondary>
					{now === "review"
						? t("reviewing")
						: now === "review-preview"
							? t("previewing")
							: settings.model === null
								? t("notReadyIdeas")
								: t("reviewHint")}
				</Secondary>
			</output>
			<ErrorLine text={running.error} />
			{board.reviewPreview === null ? null : <One record={board.reviewPreview} />}
			{board.reviews.map((record) => (
				<One key={record.at} record={record} />
			))}
		</Stack>
	);
}

const KINDS = {
	done: "suggestDone",
	trim: "suggestTrim",
	merge: "suggestMerge",
	clarify: "suggestClarify",
	obsolete: "suggestObsolete",
} as const;
const VERDICTS = {
	done: "verdictDone",
	partly: "verdictPartly",
	obsolete: "verdictObsolete",
	open: "verdictOpen",
} as const;

function One({ record }: { readonly record: ReviewRecord }) {
	const { t } = useMessages(messages);
	const preview = record.trigger === "preview";
	return (
		<Stack
			align="stretch"
			data-dreaming-reviewed={preview ? "preview" : record.outcome}
			gap="xSmall"
			style={SELECTABLE}
		>
			<div>
				<strong>{when(record.at)}</strong> {preview ? `${t("previewTitle")}: ` : ""}
				{record.outcome === "failed"
					? t("failed")
					: record.outcome === "nothing"
						? t("noneToReview")
						: t("suggested", record.suggestions.length, record.ideas)}
			</div>
			<ErrorLine text={record.error || undefined} />
			{record.suggestions.map(({ kind, titles, title, text, why, evidence }) => (
				<Stack align="stretch" gap="xSmall" key={titles.join("\n")}>
					<Heading level={3} style={{ overflowWrap: "anywhere" }}>
						{t(KINDS[kind])}: {titles.join(" · ")}
					</Heading>
					<Secondary>{why}</Secondary>
					{evidence.map(({ part, path, quote }) => (
						<Secondary key={`${part}\n${quote}`}>{`${part}: “${quote}” (${path})`}</Secondary>
					))}
					{text === "" ? null : (
						<div data-selectable style={READING}>
							{title}
							{"\n\n"}
							{text}
						</div>
					)}
				</Stack>
			))}
			{(record.asked ?? []).map(({ title, questions }) => (
				<Stack align="stretch" data-dreaming-asked gap="xSmall" key={title}>
					<Heading level={3} style={{ overflowWrap: "anywhere" }}>
						{t("asks", title)}
					</Heading>
					{questions.map((question) => (
						<Secondary key={question}>{question}</Secondary>
					))}
				</Stack>
			))}
			{record.verdicts.length === 0 ? null : (
				<details open={preview}>
					<summary>{t("checked", record.verdicts.length)}</summary>
					{record.verdicts.map(({ title, verdict, why }) => (
						<Secondary key={title}>{`${title}: ${t(VERDICTS[verdict])}. ${why}`}</Secondary>
					))}
				</details>
			)}
			{record.skipped.map(({ path, why }) => (
				<Secondary key={path}>{t("skipped", path, why)}</Secondary>
			))}
			<Dropped dropped={record.dropped} open={preview} />
			{record.usage.input === 0 ? null : <Spent usage={record.usage} />}
		</Stack>
	);
}
