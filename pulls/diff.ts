// A file's hunks, as both forges give them, read into rows. Each side's text is gathered too, as the colours of a line
// depend on the lines above it on its side.

export type Row =
	| { kind: "hunk"; text: string }
	| {
			kind: "same" | "added" | "removed";
			text: string;
			/** Its numbers before and after, and its places in `before` and `after`. */
			old?: number;
			new?: number;
			oldIndex?: number;
			newIndex?: number;
	  };

export type Hunks = { rows: Row[]; before: string[]; after: string[] };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseHunks(patch: string): Hunks {
	const rows: Row[] = [];
	const before: string[] = [];
	const after: string[] = [];
	let old = 0;
	let now = 0;
	const lines = patch.split("\n");
	if (lines.at(-1) === "") lines.pop();
	for (const line of lines) {
		const hunk = HUNK.exec(line);
		const text = line.slice(1);
		if (hunk !== null) {
			old = Number(hunk[1]);
			now = Number(hunk[2]);
			rows.push({ kind: "hunk", text: line });
		} else if (line.startsWith("+")) {
			rows.push({ kind: "added", text, new: now++, newIndex: after.push(text) - 1 });
		} else if (line.startsWith("-")) {
			rows.push({ kind: "removed", text, old: old++, oldIndex: before.push(text) - 1 });
		} else if (!line.startsWith("\\")) {
			const at = { oldIndex: before.push(text) - 1, newIndex: after.push(text) - 1 };
			rows.push({ kind: "same", text, old: old++, new: now++, ...at });
		}
	}
	return { rows, before, after };
}
