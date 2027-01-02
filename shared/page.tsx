// What this repository's pages share, on Pi Roam's own controls and tokens (AGENTS.md, "Pages"): a page's column, a wait,
// supporting text, a hold that isn't ready, and the choice of clones.

import { Fieldset, Stack } from "@earendil-works/elanor-react";
import { CheckRow, ErrorLine, NotAvailable, RowList, SearchField } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, type ReactNode, useState } from "react";

const SCROLLS: CSSProperties = { blockSize: "100%", overflowY: "auto" };
const COLUMN: CSSProperties = {
	boxSizing: "border-box",
	inlineSize: "100%",
	maxInlineSize: "42rem",
	marginInline: "auto",
	padding: "var(--semantic-dimension-space-padding-large)",
};
/** Text that can be selected: Pi's pages turn that off. Safari reads only the prefixed one. */
export const SELECTABLE: CSSProperties = { WebkitUserSelect: "text", userSelect: "text" };
const SECONDARY: CSSProperties = {
	...SELECTABLE,
	color: "var(--semantic-color-text-secondary)",
	font: "var(--semantic-typography-ui-secondary)",
	overflowWrap: "anywhere",
};
/** Long text a person reads or copies: its lines kept, never wider than the page. */
export const READING: CSSProperties = { ...SELECTABLE, overflowWrap: "anywhere", whiteSpace: "pre-wrap" };

/** An app's page: one reading column that scrolls. */
export function PageColumn({ children }: { readonly children: ReactNode }) {
	return (
		<div style={SCROLLS}>
			<Stack align="stretch" gap="xLarge" style={COLUMN}>
				{children}
			</Stack>
		</div>
	);
}

/** Supporting text. */
export function Secondary({ children }: { readonly children: ReactNode }) {
	return <div style={SECONDARY}>{children}</div>;
}

/** A wait and what it is for; without a label, an empty live region that the next wait speaks in. */
export function LoadingStatus({ label }: { readonly label?: string | undefined }) {
	return (
		<output style={SECONDARY}>
			{label === undefined ? null : (
				<Stack align="center" direction="row" gap="xSmall">
					<WorkingMark working />
					{label}
				</Stack>
			)}
		</output>
	);
}

/** A hold's state, as `useHeld` and `useThing` answer it. */
type HoldState = { readonly kind: string; readonly error?: string };

/** What stands in for a page whose holds aren't all ready: its failure, that it isn't the reader's, or the wait. */
export function NotReady({ holds, loading }: { readonly holds: readonly HoldState[]; readonly loading: string }) {
	const failed = holds.find((hold) => hold.kind === "failed");
	if (failed !== undefined) return <ErrorLine text={failed.error} />;
	if (holds.some((hold) => hold.kind === "unavailable")) return <NotAvailable />;
	return (
		<PageColumn>
			<LoadingStatus label={loading} />
		</PageColumn>
	);
}

type Clone = { readonly name: string; readonly path: string };

/** More clones than this show a field to filter them. */
const FILTER_FROM = 8;
/** A long list in a page, which scrolls by itself. */
export const LIST: CSSProperties = { maxBlockSize: "20rem", overflowY: "auto" };

/** The clones to pick from, a group with its own name. A picked one always shows, whatever the filter. */
export function ClonePicker({
	clones,
	picked,
	onChange,
	label,
	filterLabel,
	clearLabel,
	loading,
	none,
	error,
	mark,
}: {
	/** None while they are looked for. */
	readonly clones: readonly Clone[] | undefined;
	readonly picked: readonly string[];
	readonly onChange: (picked: readonly string[]) => void;
	readonly label: string;
	readonly filterLabel: string;
	readonly clearLabel: string;
	readonly loading: string;
	readonly none: string;
	readonly error: string | undefined;
	/** The rows' test hook. */
	readonly mark: `data-${string}`;
}) {
	const [filter, setFilter] = useState("");
	const wanted = filter.toLowerCase();
	const all = clones ?? [];
	const shown = all.filter(({ path }) => picked.includes(path) || path.toLowerCase().includes(wanted));
	return (
		<Fieldset.Root>
			<Fieldset.Legend>{label}</Fieldset.Legend>
			<Stack align="stretch" gap="small">
				{all.length > FILTER_FROM ? (
					<SearchField
						autoFocus={false}
						clearLabel={clearLabel}
						onChange={setFilter}
						placeholder={filterLabel}
						value={filter}
					/>
				) : null}
				<LoadingStatus label={clones === undefined && error === undefined ? loading : undefined} />
				{clones?.length === 0 ? <Secondary>{none}</Secondary> : null}
				{shown.length === 0 ? null : (
					<div style={LIST}>
						<RowList>
							{shown.map(({ name, path }) => (
								<CheckRow
									checked={picked.includes(path)}
									data={{ [mark]: name }}
									description={path}
									key={path}
									label={name}
									onChange={(on) => onChange(on ? [...picked, path] : picked.filter((each) => each !== path))}
								/>
							))}
						</RowList>
					</div>
				)}
				<ErrorLine text={error} />
			</Stack>
		</Fieldset.Root>
	);
}
