// The metric over the runs: a dot for each, and a line for the best so far.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Secondary } from "../shared/page.tsx";
import type { Experiment, Run } from "./contract.ts";
import { bestOf } from "./judge.ts";
import { messages } from "./messages.ts";
import { withUnit } from "./numbers.ts";

const HEIGHT = 180;
const MARGIN = 12;
const DOT = 4;
const LINE = "var(--semantic-color-border-primary)";
const KEPT = "var(--semantic-color-text-positive)";
const DISCARDED = "var(--semantic-color-text-secondary)";
const FAILED = "var(--semantic-color-text-negative)";
const BOX: CSSProperties = { inlineSize: "100%", blockSize: HEIGHT };
const KEY: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "var(--semantic-dimension-space-gap-medium)" };
const KEY_ITEM: CSSProperties = {
	display: "inline-flex",
	alignItems: "center",
	gap: "var(--semantic-dimension-space-gap-x-small)",
};

/** Kept is filled, not kept is a ring and failed a cross: the colour isn't all that tells them apart. */
function Mark({ result, x, y }: { readonly result: Run["result"]; readonly x: number; readonly y: number }) {
	if (result === "failed") {
		const arms = `M${x - DOT} ${y - DOT}L${x + DOT} ${y + DOT}M${x + DOT} ${y - DOT}L${x - DOT} ${y + DOT}`;
		return <path d={arms} stroke={FAILED} strokeWidth="2" />;
	}
	return result === "discarded" ? (
		<circle cx={x} cy={y} fill="none" r={DOT - 1} stroke={DISCARDED} strokeWidth="2" />
	) : (
		<circle cx={x} cy={y} fill={KEPT} r={DOT} />
	);
}

function KeyItem({ result, label }: { readonly result: Run["result"]; readonly label: string }) {
	return (
		<span style={KEY_ITEM}>
			<svg aria-hidden="true" height="12" width="12">
				<Mark result={result} x={6} y={6} />
			</svg>
			{label}
		</span>
	);
}

/** An element's width, as it changes. */
function useWidth() {
	const box = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(0);
	useEffect(() => {
		const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
		observer.observe(box.current!);
		return () => observer.disconnect();
	}, []);
	return { box, width };
}

export function Chart({ experiment }: { readonly experiment: Experiment }) {
	const { t } = useMessages(messages);
	const { box, width } = useWidth();
	const { runs, metric, unit, better } = experiment;
	const values = runs.flatMap(({ value }) => value ?? []);
	const low = Math.min(...values);
	const high = Math.max(...values);
	const x = (n: number) => MARGIN + ((width - 2 * MARGIN) * n) / Math.max(1, runs.length - 1);
	const y = (value: number) =>
		high === low ? HEIGHT / 2 : MARGIN + ((HEIGHT - 2 * MARGIN) * (high - value)) / (high - low);
	// The best so far holds until a run beats it.
	const line = runs
		.map((_, n) => bestOf(runs.slice(0, n + 1)))
		.map((best, n) => (n === 0 ? `M${x(0)} ${y(best)}` : `H${x(n)}V${y(best)}`))
		.join("");
	const baseline = withUnit(runs[0]!.value!, unit);
	return (
		<div data-autoresearch-chart>
			<Secondary>{better === "lower" ? t("lower", metric) : t("higher", metric)}</Secondary>
			{high === low ? null : <Secondary>{withUnit(high, unit)}</Secondary>}
			<div ref={box} style={BOX}>
				{width === 0 ? null : (
					<svg
						aria-label={t("chart", metric, runs.length - 1, baseline, withUnit(bestOf(runs), unit))}
						fill="none"
						height={HEIGHT}
						role="img"
						width={width}
					>
						<path d={line} stroke={LINE} strokeWidth="2" />
						{runs.map((run, n) => (
							<Mark
								key={run.at}
								result={run.result}
								x={x(n)}
								// Without a value it stands where nothing is good.
								y={run.value === null ? (better === "lower" ? MARGIN : HEIGHT - MARGIN) : y(run.value)}
							/>
						))}
					</svg>
				)}
			</div>
			<Secondary>{withUnit(low, unit)}</Secondary>
			<Secondary>
				<span style={KEY}>
					<KeyItem label={t("keyKept")} result="kept" />
					<KeyItem label={t("keyDiscarded")} result="discarded" />
					<KeyItem label={t("keyFailed")} result="failed" />
				</span>
			</Secondary>
		</div>
	);
}
