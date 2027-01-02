// Beside a session: its experiment as it goes, and the buttons that pause it and let it go on.

import { Button, Dropdown, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, RowList, RowNote, useAction, useHeld, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { CSSProperties, ReactNode } from "react";
import { NotReady, PageColumn, READING, Secondary } from "../shared/page.tsx";
import { Chart } from "./chart.tsx";
import { Autoresearch, type Experiment, type Run } from "./contract.ts";
import { bestOf, gainOverNoise, STREAK } from "./judge.ts";
import { messages } from "./messages.ts";
import { percent, withUnit } from "./numbers.ts";

const READ = ["experiments"] as const;
/** So many runs more, at the limit. */
const MORE = 30;

const HEADING: CSSProperties = { ...READING, font: "var(--semantic-typography-ui-lead)", margin: 0 };
const CODE: CSSProperties = { ...READING, font: "var(--semantic-typography-code-secondary)", margin: 0 };
const LIST: CSSProperties = { listStyle: "none", margin: 0, padding: 0 };

export function AutoresearchPaneView({ session, route }: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	const hold = useHeld(Autoresearch, { session }, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const experiments = hold.kind === "ready" ? hold.held.data.experiments : null;
	if (hold.kind !== "ready" || experiments === null) return <NotReady holds={[hold]} loading={t("loading")} />;
	const last = experiments.at(-1);
	const experiment = experiments.find(({ id }) => id === route.value) ?? last;
	const send = hold.held.can.send;
	return (
		<PageColumn>
			<div data-autoresearch>
				{experiment === undefined ? (
					<Secondary>{t("none")}</Secondary>
				) : (
					<Stack align="stretch" gap="large">
						{experiments.length < 2 ? null : (
							<Choice experiments={experiments} onPick={route.replace} value={experiment.id} />
						)}
						<Standing experiment={experiment}>
							{send === undefined || experiment !== last ? null : (
								<Controls
									experiment={experiment}
									onPause={() => void action.run((ctx) => send.pause({ id: experiment.id }, ctx))}
									onResume={(more) => void action.run((ctx) => send.resume({ id: experiment.id, more }, ctx))}
									pending={action.pending}
								/>
							)}
							<ErrorLine text={action.error} />
						</Standing>
						<Numbers experiment={experiment} />
						<Chart experiment={experiment} />
						<Runs experiment={experiment} />
						<Setup experiment={experiment} />
					</Stack>
				)}
			</div>
		</PageColumn>
	);
}

function Choice({
	experiments,
	value,
	onPick,
}: {
	readonly experiments: readonly Experiment[];
	readonly value: string;
	readonly onPick: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const items = experiments
		.map(({ id, goal, startedAt }) => ({ value: id, label: `${new Date(startedAt).toLocaleString()}: ${goal}` }))
		.toReversed();
	return (
		<Dropdown.Root items={items} onValueChange={(next) => next !== null && onPick(next)} value={value}>
			<Dropdown.Trigger aria-label={t("choose")} data-autoresearch-choice density="compact">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

function useWhy({ reason, note }: Experiment): string {
	const { t } = useMessages(messages);
	switch (reason) {
		case "":
			return "";
		case "done":
			return note;
		case "person":
			return t("person", note);
		case "failed":
			return t("failed", note);
		case "streak":
			return t("streak", STREAK);
		default:
			return t(reason);
	}
}

/** The goal and how it stands. */
function Standing({ experiment, children }: { readonly experiment: Experiment; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const why = useWhy(experiment);
	return (
		<Stack align="stretch" gap="small">
			<h2 style={HEADING}>{experiment.goal}</h2>
			<output data-autoresearch-state={experiment.state}>
				<Secondary>
					{t(experiment.state)}
					{why === "" ? null : `. ${why}`}
				</Secondary>
			</output>
			{experiment.replaces ? <Secondary>{t("replaces")}</Secondary> : null}
			{children}
		</Stack>
	);
}

function Controls({
	experiment,
	pending,
	onPause,
	onResume,
}: {
	readonly experiment: Experiment;
	readonly pending: boolean;
	readonly onPause: () => void;
	readonly onResume: (more: number) => void;
}) {
	const { t } = useMessages(messages);
	if (experiment.state === "finished") return null;
	const running = experiment.state === "running";
	const more = experiment.runs.length - 1 >= experiment.maxRuns ? MORE : 0;
	// One button for both, which keeps the focus as it changes.
	return (
		<>
			<Stack direction="row" gap="small">
				<Button
					hierarchy={running ? "secondary" : "primary"}
					onClick={() => (running ? onPause() : onResume(more))}
					pending={pending}
					{...{ [running ? "data-autoresearch-pause" : "data-autoresearch-resume"]: "" }}
				>
					{running ? t("pause") : more === 0 ? t("resume") : t("more", more)}
				</Button>
			</Stack>
			{running ? <Secondary>{t("pauseHint")}</Secondary> : null}
		</>
	);
}

function Numbers({ experiment }: { readonly experiment: Experiment }) {
	const { t } = useMessages(messages);
	const { runs, unit, maxRuns } = experiment;
	const baseline = runs[0]!.value!;
	const best = bestOf(runs);
	const by = best === baseline ? "" : percent(baseline, best);
	const noise = gainOverNoise(runs);
	return (
		<div>
			<RowList>
				<ValueRow label={t("baseline")} value={withUnit(baseline, unit)} />
				<ValueRow label={t("best")} value={`${withUnit(best, unit)}${by === "" ? "" : ` (${by})`}`} />
				<ValueRow label={t("runs")} value={t("runsOf", runs.length - 1, maxRuns)} />
				{noise === undefined ? null : <ValueRow label={t("noise")} value={t("noiseIs", noise.toFixed(1))} />}
			</RowList>
			{noise === undefined ? null : <RowNote>{t("noiseNote")}</RowNote>}
		</div>
	);
}

const RESULTS = {
	baseline: "resultBaseline",
	kept: "resultKept",
	discarded: "resultDiscarded",
	failed: "resultFailed",
} as const;

function Runs({ experiment }: { readonly experiment: Experiment }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap="small">
			<h3 style={HEADING}>{t("runsHeading")}</h3>
			<ol reversed style={LIST}>
				<Stack align="stretch" gap="medium">
					{experiment.runs
						.map((run, number) => (
							<li data-autoresearch-run={run.result} key={run.at}>
								<RunLine number={number} run={run} unit={experiment.unit} />
							</li>
						))
						.toReversed()}
				</Stack>
			</ol>
		</Stack>
	);
}

function RunLine({ run, number, unit }: { readonly run: Run; readonly number: number; readonly unit: string }) {
	const { t } = useMessages(messages);
	const told = [
		[t("why"), run.why],
		[t("learned"), run.learned],
		[t("problem"), run.problem],
		[run.result === "kept" ? t("commit") : t("recorded"), run.commit],
	].filter(([, text]) => text !== "");
	return (
		<>
			<div style={READING}>{number === 0 ? t("resultBaseline") : run.what}</div>
			<Secondary>
				{[
					...(number === 0 ? [] : [t("run", number), t(RESULTS[run.result])]),
					...(run.value === null ? [] : [withUnit(run.value, unit)]),
				].join(" · ")}
			</Secondary>
			{told.length === 0 ? null : (
				<details>
					<summary aria-label={`${t("details")}: ${t("run", number)}`}>{t("details")}</summary>
					{told.map(([label, text]) => (
						<Secondary key={label}>{`${label}: ${text}`}</Secondary>
					))}
				</details>
			)}
		</>
	);
}

/** What is measured, and where. */
function Setup({ experiment }: { readonly experiment: Experiment }) {
	const { t } = useMessages(messages);
	return (
		<details data-autoresearch-script>
			<summary>{t("script")}</summary>
			<pre style={CODE}>{experiment.script}</pre>
			<Secondary>{`${t("folder")}: ${experiment.folder}`}</Secondary>
			{experiment.branch === "" ? null : <Secondary>{`${t("branch")}: ${experiment.branch}`}</Secondary>}
		</details>
	);
}
