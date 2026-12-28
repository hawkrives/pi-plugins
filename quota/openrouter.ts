// What OpenRouter says of a key (`/key`, any key) and of the account's credit (`/credits`, a key allowed to read it).
// Both are documented: https://openrouter.ai/docs/api-reference. Amounts are in US dollars.

import { number, object, request, UsageError } from "./usage.ts";

const API = "https://openrouter.ai/api/v1";

export type Reset = "" | "daily" | "weekly" | "monthly";

export type KeyInfo = {
	/** A management key: it calls no model, so its own use says nothing. */
	readonly management: boolean;
	/** What the key used in the current UTC day, week (from Monday) and month. */
	readonly today: number;
	readonly week: number;
	readonly month: number;
	/** The key's own limit, `null`: none. */
	readonly limit: { readonly amount: number; readonly used: number; readonly resetsAt: number | null } | null;
};

export type Credits = {
	readonly left: number;
	/** What is left of the account's grants, which may expire or hold for some models only; `null`: it has none. */
	readonly grants: number | null;
};

/** When a limit that resets `every` next does, after `now`: OpenRouter counts in UTC days, and weeks from Monday. */
export function nextReset(every: unknown, now: number): number | null {
	const at = new Date(now);
	const [year, month, day] = [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()];
	if (every === "daily") return Date.UTC(year, month, day + 1);
	if (every === "weekly") return Date.UTC(year, month, day + ((8 - at.getUTCDay()) % 7 || 7));
	if (every === "monthly") return Date.UTC(year, month + 1, 1);
	return null;
}

const need = (value: unknown): number => {
	const found = number(value);
	if (found === undefined) throw new UsageError("unexpected");
	return found;
};

export function keyInfo(body: unknown, now: number): KeyInfo {
	const data = object(object(body)?.data);
	if (data === undefined) throw new UsageError("unexpected");
	const management = data.is_management_key === true;
	const amount = data.limit === null || data.limit === undefined ? null : need(data.limit);
	return {
		management,
		today: need(data.usage_daily),
		week: need(data.usage_weekly),
		month: need(data.usage_monthly),
		// Not `usage`, which counts all time: a limit that resets starts over.
		limit:
			amount === null
				? null
				: {
						amount,
						used: Math.max(0, amount - need(data.limit_remaining)),
						resetsAt: nextReset(data.limit_reset, now),
					},
	};
}

export function creditsInfo(body: unknown): Credits {
	const data = object(object(body)?.data);
	if (data === undefined) throw new UsageError("unexpected");
	const grants = number(data.grant_credits);
	return {
		left: need(data.total_credits) - need(data.total_usage),
		grants: grants === undefined ? null : grants - (number(data.grant_usage) ?? 0),
	};
}

const headers = (key: string) => ({ Authorization: `Bearer ${key}`, Accept: "application/json" });

export async function readKey(key: string): Promise<KeyInfo> {
	return keyInfo((await request(`${API}/key`, headers(key))).body, Date.now());
}

/** `undefined`: this key isn't told the credit. */
export async function readCredits(key: string): Promise<Credits | undefined> {
	const { forbidden, body } = await request(`${API}/credits`, headers(key), true);
	return forbidden ? undefined : creditsInfo(body);
}
