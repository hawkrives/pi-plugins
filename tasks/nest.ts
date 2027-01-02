// Where workers stand in the sidebar's list of sessions: right after their coordinator.

type Session = { readonly workspace: string };

export type Nested<Row> = {
	/** The rows to list, each coordinator's workers after it, but those of a folded one. */
	readonly sessions: readonly Row[];
	/** The workers listed below a coordinator. */
	readonly workers: ReadonlySet<string>;
	/** The coordinators with workers to list, folded or not. */
	readonly coordinators: ReadonlySet<string>;
};

/**
 * Nests `listed`, the sessions the sidebar lists. `all` are those of the place, in order: it has the pinned ones too,
 * which the sidebar leaves out, and a pinned coordinator is put back for its workers. `above`: each worker's
 * coordinator. A worker whose coordinator isn't there stands on its own.
 */
export function nested<Row extends Session>(
	listed: readonly Row[],
	all: readonly Row[],
	above: ReadonlyMap<string, string>,
	folded: ReadonlySet<string>,
): Nested<Row> {
	const there = new Set(all.map(({ workspace }) => workspace));
	const below = new Map<string, Row[]>();
	for (const row of listed) {
		const coordinator = above.get(row.workspace);
		if (coordinator === undefined || !there.has(coordinator)) continue;
		below.set(coordinator, [...(below.get(coordinator) ?? []), row]);
	}
	const workers = new Set([...below.values()].flat().map(({ workspace }) => workspace));
	const shown = new Set(listed.map(({ workspace }) => workspace));
	const sessions = all.flatMap((row) => {
		if (workers.has(row.workspace) || !(shown.has(row.workspace) || below.has(row.workspace))) return [];
		return folded.has(row.workspace) ? [row] : [row, ...(below.get(row.workspace) ?? [])];
	});
	return { sessions, workers, coordinators: new Set(below.keys()) };
}
