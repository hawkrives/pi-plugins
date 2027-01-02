// A hue for the folders that are open: each name's own, by its hash, and their mix.

/** FNV-1a, then MurmurHash3's last steps, so that names that differ in one letter land far apart. */
function hash(text: string): number {
	let value = 0x811c9dc5;
	for (const byte of new TextEncoder().encode(text)) value = Math.imul(value ^ byte, 0x01000193);
	value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
	value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
	return (value ^ (value >>> 16)) >>> 0;
}

/**
 * The hue for folders `names`, in degrees from 0 to 360; none without a folder. Several mix by direction on the colour
 * wheel, and only the hue is taken: mixed as colours, two from opposite sides would give grey.
 */
export function hueOf(names: readonly string[]): number | undefined {
	// Sorted: a sum of fractions depends on its order in the last digits.
	const angles = [...new Set(names)].sort().map((name) => (hash(name) / 2 ** 32) * 2 * Math.PI);
	if (angles.length === 0) return undefined;
	const x = angles.reduce((sum, angle) => sum + Math.cos(angle), 0);
	const y = angles.reduce((sum, angle) => sum + Math.sin(angle), 0);
	return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
