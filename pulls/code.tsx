// What a pull or merge request changes: its files, each with its diff.

import { Button, HighlightedCode } from "@earendil-works/elanor-react";
import {
	ChevronRightIcon,
	CodeLines,
	codeLanguage,
	ErrorLine,
	ExpandMoreIcon,
	type ShownLines,
	useAction,
	useCodeColors,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { memo, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { LoadingStatus, Secondary } from "../shared/page.tsx";
import type { ChangedFile, Files, Item } from "./contract.ts";
import { parseHunks, type Row } from "./diff.ts";
import { messages } from "./messages.ts";
import styles from "./pulls.module.css";
import type { Reader } from "./reader.ts";

/** Files stand open until this many characters of changes do: more at once is slow to draw. A larger one starts shut. */
const OPEN = 200_000;
const OPEN_EACH = 40_000;

/** The files that start open. */
function startsOpen(files: readonly ChangedFile[]): ReadonlySet<string> {
	let drawn = 0;
	const open = files.filter(({ patch = "" }) => {
		if (patch.length > OPEN_EACH || drawn + patch.length > OPEN) return false;
		drawn += patch.length;
		return true;
	});
	return new Set(open.map(({ path }) => path));
}

export function ChangedFiles({
	item,
	reader,
	turn,
	goal,
}: {
	readonly item: Item;
	readonly reader: Reader;
	/** Another one: read them again. */
	readonly turn: number;
	/** The file to go to, and which press asked. */
	readonly goal: { readonly path: string; readonly press: number } | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(reader);
	const [shown, setShown] = useState<Files>();
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set<string>());
	const root = useRef<HTMLDivElement>(null);
	const read = useEffectEvent(async () => {
		const result = await action.overlap((ctx) => reader.files({ url: item.url }, ctx));
		if (result.kind !== "done") return;
		if (shown === undefined) setOpen(startsOpen(result.value.files));
		setShown(result.value);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a turn is a reading.
	useEffect(() => {
		void read();
	}, [turn]);

	const [going, setGoing] = useState<string>();
	const goTo = useCallback((path: string) => {
		setOpen((before) => new Set([...before, path]));
		setGoing(path);
	}, []);
	useEffect(() => {
		if (goal !== undefined) goTo(goal.path);
	}, [goal, goTo]);
	// Once the file is drawn open.
	useEffect(() => {
		if (going === undefined || shown === undefined) return;
		const file = root.current?.querySelector<HTMLElement>(`[data-pulls-file="${CSS.escape(going)}"]`);
		file?.scrollIntoView({ block: "start" });
		file?.querySelector("button")?.focus({ preventScroll: true });
		setGoing(undefined);
	}, [going, shown]);

	const toggle = useCallback(
		(path: string) =>
			setOpen((before) => {
				const next = new Set(before);
				if (!next.delete(path)) next.add(path);
				return next;
			}),
		[],
	);
	if (shown === undefined) {
		return (
			<>
				<LoadingStatus label={action.error === undefined ? t("loadingCode") : undefined} />
				<ErrorLine text={action.error} />
			</>
		);
	}
	const { files, more } = shown;
	return (
		<div className={styles.files} ref={root}>
			<ErrorLine text={action.error} />
			{files.length === 0 ? <Secondary>{t("noFiles")}</Secondary> : null}
			{files.length < 2 ? null : (
				<details>
					<summary className={styles.fold}>{t("filesHead", files.length)}</summary>
					<ul className={styles.list}>
						{files.map((file) => (
							<li key={file.path}>
								<button className={styles.listed} onClick={() => goTo(file.path)} type="button">
									<span className={styles.path}>{file.path}</span>
									<Counts file={file} />
								</button>
							</li>
						))}
					</ul>
				</details>
			)}
			{files.map((file) => (
				<FileDiff file={file} key={file.path} onToggle={toggle} open={open.has(file.path)} url={item.url} />
			))}
			{more ? <Secondary>{t("moreFiles")}</Secondary> : null}
		</div>
	);
}

function Counts({ file }: { readonly file: ChangedFile }) {
	return (
		<span className={styles.counts}>
			<span className={styles.added}>{`+${file.added}`}</span>
			<span className={styles.removed}>{`−${file.removed}`}</span>
		</span>
	);
}

const FileDiff = memo(function FileDiff({
	file,
	url,
	open,
	onToggle,
}: {
	readonly file: ChangedFile;
	readonly url: string;
	readonly open: boolean;
	readonly onToggle: (path: string) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.file} data-pulls-at={file.path} data-pulls-file={file.path} data-pulls-url={url}>
			<Button
				aria-expanded={open}
				className={styles.fileHead}
				hierarchy="tertiary"
				iconStart={open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				onClick={() => onToggle(file.path)}
			>
				<span className={styles.fileName}>
					<span className={styles.path}>{file.path}</span>
					{file.status === "changed" ? null : <span className={styles.status}>{t(`file_${file.status}`)}</span>}
					<Counts file={file} />
				</span>
			</Button>
			{open ? (
				<>
					{file.status === "renamed" ? <Secondary>{t("renamed", file.from)}</Secondary> : null}
					{file.patch === undefined ? (
						<Secondary>{t("noPatch")}</Secondary>
					) : (
						<Diff language={codeLanguage(file.path)} patch={file.patch} />
					)}
				</>
			) : null}
		</section>
	);
});

const NO_COLORS = { from: 0, lines: [] };

/** The lines of a side's text that the rows `shown` hold. */
function sideShown(rows: readonly Row[], index: "oldIndex" | "newIndex", shown: ShownLines | undefined) {
	if (shown === undefined) return undefined;
	const held = rows.slice(shown.from, shown.to).flatMap((row) => (row.kind === "hunk" ? [] : (row[index] ?? [])));
	return held.length === 0 ? { from: 0, to: 0 } : { from: held[0]!, to: held.at(-1)! + 1 };
}

/** One column, with each line's number before and after; only what is on screen is coloured. */
function Diff({ patch, language }: { readonly patch: string; readonly language: string | undefined }) {
	const { rows, before, after } = useMemo(() => parseHunks(patch), [patch]);
	const [shown, setShown] = useState<ShownLines>();
	const old = useCodeColors(before.join("\n"), language, sideShown(rows, "oldIndex", shown));
	const now = useCodeColors(after.join("\n"), language, sideShown(rows, "newIndex", shown));
	const lines = useMemo(() => rows.map(({ text }) => text), [rows]);
	const line = useCallback(
		(index: number) => {
			const row = rows[index]!;
			if (row.kind === "hunk")
				return (
					<div className={styles.hunk} data-pulls-row={row.kind} data-pulls-text={row.text}>
						{row.text}
					</div>
				);
			const tokens =
				row.kind === "removed" ? old.lines[row.oldIndex! - old.from] : now.lines[row.newIndex! - now.from];
			return (
				<div
					className={styles.row}
					data-new={row.new}
					data-old={row.old}
					data-pulls-row={row.kind}
					data-pulls-text={row.text}
				>
					<span className={styles.number}>{row.old}</span>
					<span className={styles.number}>{row.new}</span>
					<span className={styles.sign}>{SIGNS[row.kind]}</span>
					<span>{tokens === undefined ? row.text : <HighlightedCode lines={[tokens]} />}</span>
				</div>
			);
		},
		[rows, old, now],
	);
	return (
		// biome-ignore lint/a11y/noNoninteractiveTabindex: long lines scroll by the keyboard too
		<div className={styles.diff} data-selectable tabIndex={0}>
			<CodeLines colors={NO_COLORS} line={line} lines={lines} onShown={setShown} />
		</div>
	);
}

const SIGNS = { added: "+", removed: "−", same: " " } as const;
