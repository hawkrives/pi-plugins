// A session's creature: drawn from its id, so it is the same on every device and nothing is stored. An 8 by 8 grid,
// mirrored, put together from a crown, a head and feet, in one of six colours. Plain data; `creature.tsx` draws it.

export const COLORS = ["coral", "amber", "blue", "mint", "violet", "sky"] as const;
export type CreatureColor = (typeof COLORS)[number];

/** Left halves, the outer column first: `#` body, `o` eye. The right half is the mirror. */
const CROWNS: readonly (readonly [string, string])[] = [
	[".#..", "..#."],
	[".#..", ".##."],
	["#...", "##.."],
	["...#", "..##"],
	["....", "..##"],
	[".#.#", ".###"],
	["..#.", "..##"],
	["##..", ".##."],
];
const HEADS: readonly (readonly [string, string, string, string])[] = [
	[".###", "##o#", "####", ".###"],
	["####", "##o#", "####", "####"],
	[".###", "#oo#", "####", "####"],
	["..##", ".#o#", "####", "####"],
	["####", "##o#", "##o#", "####"],
	[".###", "##o#", "##.#", ".###"],
];
/** Two steps of a walk each. */
const FEET: readonly (readonly [readonly [string, string], readonly [string, string]])[] = [
	[
		["#.#.", "#.#."],
		[".#.#", "#..#"],
	],
	[
		[".#..", "##.."],
		[".#..", "..#."],
	],
	[
		[".##.", ".#.."],
		[".##.", "#.#."],
	],
	[
		["##.#", "#..."],
		["##.#", ".#.."],
	],
	[
		["#..#", "...."],
		[".#.#", "#..."],
	],
];

/** SVG path data on an 8 by 8 view box: the body, its eyes, and the feet at each step. */
export type Creature = {
	readonly color: CreatureColor;
	readonly body: string;
	readonly eyes: string;
	readonly lids: string;
	readonly steps: readonly [string, string];
	/** Where its walk and blink start, so a row of them never moves as one. */
	readonly beat: number;
};

/** FNV-1a over the id: neighbours made in one millisecond still differ. */
function hash(text: string): number {
	let value = 0x811c9dc5;
	for (let at = 0; at < text.length; at++) {
		value ^= text.charCodeAt(at);
		value = Math.imul(value, 0x01000193);
	}
	// A last mix: the low bits alone pick the parts.
	value ^= value >>> 15;
	value = Math.imul(value, 0x2c1b3c6d);
	value ^= value >>> 12;
	return value >>> 0;
}

/** The runs of `mark` in mirrored `rows` starting at `top`, as path data. */
function draw(rows: readonly string[], mark: string, top: number, height = 1): string {
	let path = "";
	rows.forEach((half, row) => {
		const whole = half + [...half].reverse().join("");
		for (let from = 0; from < whole.length; from++) {
			if (whole[from] !== mark) continue;
			let to = from;
			while (whole[to + 1] === mark) to++;
			path += `M${from} ${top + row + 1 - height}h${to - from + 1}v${height}h${from - to - 1}z`;
			from = to;
		}
	});
	return path;
}

const made = new Map<string, Creature>();

export function creatureOf(id: string): Creature {
	const known = made.get(id);
	if (known !== undefined) return known;
	const seed = hash(id);
	const pick = <T>(list: readonly T[], shift: number): T => list[(seed >>> shift) % list.length] as T;
	const head = pick(HEADS, 5);
	const [first, second] = pick(FEET, 11);
	const creature: Creature = {
		color: pick(COLORS, 17),
		body: draw(pick(CROWNS, 0), "#", 0) + draw(head, "#", 2),
		eyes: draw(head, "o", 2),
		lids: draw(
			head.map((row, at) => (head[at - 1]?.includes("o") ? row.replaceAll("o", "#") : row)),
			"o",
			2,
			0.5,
		),
		steps: [draw(first, "#", 6), draw(second, "#", 6)],
		beat: (seed >>> 21) % 8,
	};
	made.set(id, creature);
	return creature;
}
