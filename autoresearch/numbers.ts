// Values and changes, as people and agents read them.

/** By how many percent `to` differs from `from`; none from zero. */
export const change = (from: number, to: number): number | undefined =>
	from === 0 ? undefined : ((to - from) / Math.abs(from)) * 100;

export function percent(from: number, to: number): string {
	const by = change(from, to);
	return by === undefined ? "" : `${by > 0 ? "+" : ""}${Number(by.toFixed(1))}%`;
}

export function withUnit(value: number, unit: string): string {
	const shown = Number(value.toPrecision(6));
	return unit === "" ? `${shown}` : `${shown} ${unit}`;
}
