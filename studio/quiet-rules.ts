// How calm a chat is, as rules over its rows alone: which quiet lines take no room, and which are one. What a row holds is
// read from the page, and what is found out here put on it, by `quiet-rows.ts`.

/** A row of the conversation, as far as it matters here. */
export type RowSeen = {
	/** The entry it shows, or what else names it; the same as long as it is there. */
	readonly key: string;
	/** There is nothing of it to see. */
	readonly empty?: boolean;
	/** A quiet line stands in it. */
	readonly line?: boolean;
	/** An answer that is a tick and nothing more: the agent has nothing to add. */
	readonly tick?: boolean;
	/** Somebody came here by a link or a search. */
	readonly visited?: boolean;
	/** Its line is unfolded: somebody reads it. */
	readonly open?: boolean;
};

/** What is known of the list beside its rows. */
export type Around = {
	/** Whether Pi's Detail level is a quiet one. */
	readonly quiet: boolean;
	/** The conversation's beginning is among the rows. */
	readonly begins: boolean;
};

/** The rows that take no room, by index: the quiet lines and bare ticks at a quiet level, and none where nothing else is there to see. */
export function awayOf(rows: readonly RowSeen[], { quiet, begins }: Around): ReadonlySet<number> {
	if (!quiet) return new Set();
	const isSeen = (at: number) => rows[at]?.empty !== true;
	// What a session was begun with is reachable at its top.
	const top = begins ? rows.findIndex((_, at) => isSeen(at)) : -1;
	const lines = new Set(
		rows.flatMap(({ line, tick, visited }, at) => ((line || tick) && !visited && at !== top ? [at] : [])),
	);
	return rows.some((_, at) => isSeen(at) && !lines.has(at)) ? lines : new Set();
}

export type Run = {
	/** The indexes of its first and its last row. */
	readonly from: number;
	readonly to: number;
	/** How many lines it is; not what isn't seen between them. */
	readonly count: number;
	readonly shown: boolean;
};

/**
 * The runs of two quiet lines and more. `unfolded`: the keys of the lines of a run a person unfolded; one that comes to
 * such a run stands in it. One read by itself while its run is folded is left out of it, so that nothing is folded over
 * it.
 */
export function runsOf(rows: readonly RowSeen[], unfolded: ReadonlySet<string>): readonly Run[] {
	const runs: Run[] = [];
	let lines: number[] = [];
	const end = () => {
		const shown = lines.some((at) => unfolded.has(rows[at]?.key ?? ""));
		let part: number[] = [];
		const close = () => {
			const [from, to] = [part[0], part.at(-1)];
			if (from !== undefined && to !== undefined && part.length > 1)
				runs.push({ from, to, count: part.length, shown });
			part = [];
		};
		for (const at of lines) {
			if (rows[at]?.open === true && !shown) close();
			else part.push(at);
		}
		close();
		lines = [];
	};
	for (const [at, { empty, line }] of rows.entries()) {
		if (line) lines.push(at);
		else if (!empty) end();
	}
	end();
	return runs;
}
