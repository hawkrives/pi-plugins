// The checks of a pull or merge request, and the logs of their jobs.

import { Button, Link, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { LoadingStatus, Secondary } from "../shared/page.tsx";
import type { Check } from "./contract.ts";
import { readable } from "./log.ts";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import type { Reader } from "./reader.ts";

const isQuiet = ({ state }: Check) => state === "passed" || state === "skipped";
/** The most lines of a log that are drawn: its last ones. */
const LINES = 3000;

export function Checks({
	checks,
	more,
	reader,
}: {
	readonly checks: readonly Check[];
	readonly more: boolean;
	readonly reader: Reader;
}) {
	const { t } = useMessages(messages);
	if (checks.length === 0) return <Secondary>{t("noChecks")}</Secondary>;
	const quiet = checks.filter(isQuiet);
	const loud = checks.filter((check) => !isQuiet(check));
	const rows = (some: readonly Check[]) => (
		<ul className={styles.list}>
			{some.map((check) => (
				<li key={check.url || `${check.group} ${check.name}`}>
					<CheckLine check={check} reader={reader} />
				</li>
			))}
		</ul>
	);
	return (
		<Stack align="stretch" gap="medium">
			{rows(loud)}
			{quiet.length === 0 ? null : (
				<details open={loud.length === 0}>
					<summary className={styles.fold}>{t("quiet", quiet.length)}</summary>
					{rows(quiet)}
				</details>
			)}
			{more ? <Secondary>{t("moreChecks")}</Secondary> : null}
		</Stack>
	);
}

function CheckLine({ check, reader }: { readonly check: Check; readonly reader: Reader }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const name = check.name || t("pipeline");
	return (
		<div className={styles.check} data-pulls-check={name}>
			<div className={styles.checkHead}>
				<div className={styles.checkName}>
					<div>{name}</div>
					<Secondary>
						<span className={styles.outcome} data-state={check.state}>
							{t(`check_${check.state}`)}
						</span>
						{check.group === "" ? null : ` · ${check.group}`}
					</Secondary>
				</div>
				{check.log ? (
					<Button
						aria-expanded={open}
						aria-label={t("logOf", name)}
						data-pulls-log-open
						density="compact"
						hierarchy="secondary"
						onClick={() => setOpen(!open)}
					>
						{t("log")}
					</Button>
				) : null}
				{check.url === "" ? null : (
					<Link aria-label={`${name}: ${t("openCheck")}`} href={check.url} rel="noreferrer" target="_blank">
						{t("openCheck")}
					</Link>
				)}
			</div>
			{open ? <Log name={name} reader={reader} url={check.url} /> : null}
		</div>
	);
}

function Log({ reader, url, name }: { readonly reader: Reader; readonly url: string; readonly name: string }) {
	const { t } = useMessages(messages);
	const action = useAction(reader);
	const [log, setLog] = useState<{ readonly text: string; readonly cut: boolean }>();
	const box = useRef<HTMLElement>(null);
	const read = useEffectEvent(async () => {
		const result = await action.run((ctx) => reader.log({ url }, ctx));
		if (result.kind === "done") setLog(result.value);
	});
	useEffect(() => {
		void read();
	}, []);
	const all = useMemo(() => readable(log?.text ?? ""), [log]);
	const lines = all.slice(-LINES);
	// A failure is told well before the end, which is the runner tidying up.
	useEffect(() => {
		const shown = box.current;
		if (shown === null || log === undefined) return;
		const error = [...shown.querySelectorAll<HTMLElement>('[data-mark="error"]')].at(-1);
		shown.scrollTop = error === undefined ? shown.scrollHeight : error.offsetTop - shown.clientHeight / 2;
	}, [log]);
	if (log === undefined) {
		return (
			<>
				<LoadingStatus label={action.error === undefined ? t("loadingLog") : undefined} />
				<ErrorLine text={action.error} />
			</>
		);
	}
	if (lines.length === 0) return <Secondary>{t("logEmpty")}</Secondary>;
	return (
		<>
			{log.cut || lines.length < all.length ? <Secondary>{t("logCut")}</Secondary> : null}
			<section
				aria-label={t("logOf", name)}
				className={styles.log}
				data-pulls-at={t("logOf", name)}
				data-pulls-log
				data-pulls-url={url}
				data-selectable
				ref={box}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls by the keyboard too
				tabIndex={0}
			>
				{lines.map((line, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a log's lines don't move
					<div data-mark={line.mark} key={index}>
						{line.text || " "}
					</div>
				))}
			</section>
		</>
	);
}
