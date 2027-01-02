// The hues of the folders that are open: each name's own, by its hash, and their mix.

/** FNV-1a, then MurmurHash3's last steps, so that names that differ in one letter land far apart. */
function hash(text: string): number {
	let value = 0x811c9dc5;
	for (const byte of new TextEncoder().encode(text)) value = Math.imul(value ^ byte, 0x01000193);
	value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
	value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
	return (value ^ (value >>> 16)) >>> 0;
}

/**
 * The own hue of each of folders `names`, in degrees from 0 to 360, in the rainbow's order. It starts after the widest
 * gap between two of them, so that each stands beside those most like it: pink and red, at the wheel's two ends, too.
 */
export function huesOf(names: readonly string[]): number[] {
	const hues = [...new Set(names)].map((name) => (hash(name) / 2 ** 32) * 360).sort((a, b) => a - b);
	const gapBefore = (at: number) => (hues[at]! - hues.at(at - 1)! + 360) % 360;
	let start = 0;
	for (const at of hues.keys()) if (gapBefore(at) > gapBefore(start)) start = at;
	return [...hues.slice(start), ...hues.slice(0, start)];
}

/**
 * The one hue for folders `names`, in degrees from 0 to 360; none without a folder. Several mix by direction on the colour
 * wheel, and only the hue is taken: mixed as colours, two from opposite sides would give grey.
 */
export function hueOf(names: readonly string[]): number | undefined {
	// In one order: a sum of fractions depends on it in the last digits.
	const angles = huesOf(names).map((hue) => (hue * Math.PI) / 180);
	if (angles.length === 0) return undefined;
	const x = angles.reduce((sum, angle) => sum + Math.cos(angle), 0);
	const y = angles.reduce((sum, angle) => sum + Math.sin(angle), 0);
	return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
