// When a night is due. Times are milliseconds since the epoch; "HH:MM" is in the server's time zone.

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The instant of `time` on `day` days after `from`'s date. */
function on(from: number, day: number, time: string): number {
	const [hours, minutes] = time.split(":").map(Number) as [number, number];
	const date = new Date(from);
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + day, hours, minutes).getTime();
}

/** The latest scheduled instant that is not after `now`. However long the machine slept, there is only this one. */
export function lastSlot(now: number, time: string): number {
	const today = on(now, 0, time);
	return today <= now ? today : on(now, -1, time);
}

export function nextSlot(now: number, time: string): number {
	const today = on(now, 0, time);
	return today > now ? today : on(now, 1, time);
}

/** When to tell the person about a night that ended at `end`: at once in the 12 hours from `tellAt`, else at its next. */
export function tellTime(end: number, tellAt: string): number {
	return end - lastSlot(end, tellAt) < 12 * 3_600_000 ? end : nextSlot(end, tellAt);
}

export type Schedule = {
	/** The slot the last scheduled night covered. */
	readonly slot: number;
	/** Failed attempts at the current one. */
	readonly attempts: number;
	readonly retryAt: number;
};

/** The slot to run for now; `undefined` when nothing is due. */
export function due(schedule: Schedule, now: number, time: string): number | undefined {
	const slot = lastSlot(now, time);
	if (slot <= schedule.slot || now < schedule.retryAt) return undefined;
	return slot;
}

/** After a run for `slot`: a failed night is tried once more after `retryIn`, then left until the next. */
export function after(schedule: Schedule, slot: number, failed: boolean, now: number, retryIn: number): Schedule {
	if (failed && schedule.attempts === 0) return { slot: schedule.slot, attempts: 1, retryAt: now + retryIn };
	return { slot, attempts: 0, retryAt: 0 };
}
