// What Claude and Copilot say is used, and how any service is asked. Their addresses aren't documented: an answer of
// another shape is `unexpected`.

import type { Limit } from "./contract.ts";

export class UsageError extends Error {
	readonly problem: "signInAgain" | "unreachable" | "unexpected";
	constructor(problem: UsageError["problem"]) {
		super(`quota: ${problem}`);
		this.problem = problem;
	}
}

export type Usage = { readonly plan: string; readonly limits: Limit[] };

type Json = Record<string, unknown>;

export const object = (value: unknown): Json | undefined =>
	value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
export const number = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isFinite(value) ? value : undefined;
const time = (value: unknown): number | null => {
	const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
	return Number.isNaN(at) ? null : at;
};
const words = (key: string) => {
	const text = key.replaceAll("_", " ");
	return (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 80);
};

const CLAUDE_NAMES: Readonly<Record<string, string>> = {
	five_hour: "5-hour limit",
	seven_day: "Weekly limit",
	seven_day_opus: "Weekly Opus limit",
	seven_day_sonnet: "Weekly Sonnet limit",
	extra_usage: "Extra usage",
};

/** Every entry with a `utilization` (percent used) is a limit. */
export function claudeUsage(body: unknown): Usage {
	const found = object(body);
	if (found === undefined) throw new UsageError("unexpected");
	const limits = Object.entries(found).flatMap(([key, value]): Limit[] => {
		const entry = object(value);
		const used = number(entry?.utilization);
		if (entry === undefined || used === undefined) return [];
		return [{ name: CLAUDE_NAMES[key] ?? words(key), used, detail: "", resetsAt: time(entry.resets_at) }];
	});
	if (limits.length === 0 && !("five_hour" in found)) throw new UsageError("unexpected");
	return { plan: "", limits: limits.slice(0, 30) };
}

export function copilotUsage(body: unknown): Usage {
	const found = object(body);
	const snapshots = object(found?.quota_snapshots);
	// The free plan's answer counts what is left of each monthly quota instead.
	const left = object(found?.limited_user_quotas);
	const monthly = object(found?.monthly_quotas);
	if (found === undefined || (snapshots === undefined && (left === undefined || monthly === undefined))) {
		throw new UsageError("unexpected");
	}
	const resetsAt = time(found.quota_reset_date_utc ?? found.quota_reset_date ?? found.limited_user_reset_date);
	const limits: Limit[] = [];
	for (const [key, value] of Object.entries(snapshots ?? {})) {
		const entry = object(value);
		if (entry === undefined) continue;
		const name = key === "premium_interactions" ? "Premium requests" : words(key);
		if (entry.unlimited === true) {
			limits.push({ name, used: null, detail: "", resetsAt: null });
			continue;
		}
		const total = number(entry.entitlement);
		const remaining = number(entry.remaining);
		const percent = number(entry.percent_remaining);
		if (percent === undefined) continue;
		const detail = total === undefined || remaining === undefined ? "" : `${total - remaining} / ${total}`;
		limits.push({ name, used: 100 - percent, detail, resetsAt });
	}
	if (snapshots === undefined) {
		for (const [key, value] of Object.entries(monthly ?? {})) {
			const total = number(value);
			const remaining = number(left?.[key]);
			if (total === undefined || total <= 0 || remaining === undefined) continue;
			const used = total - remaining;
			limits.push({ name: words(key), used: (used / total) * 100, detail: `${used} / ${total}`, resetsAt });
		}
	}
	return {
		plan: typeof found.copilot_plan === "string" ? words(found.copilot_plan) : "",
		limits: limits.slice(0, 30),
	};
}

/** A service's JSON answer. With `mayRefuse`, a 403 is an answer: this sign-in isn't told that. */
export async function request(
	url: string,
	headers: Record<string, string>,
	mayRefuse = false,
): Promise<{ readonly forbidden: boolean; readonly body: unknown }> {
	let response: Response;
	try {
		response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), redirect: "error" });
	} catch {
		throw new UsageError("unreachable");
	}
	if (response.status === 401) throw new UsageError("signInAgain");
	if (response.status === 403 && mayRefuse) return { forbidden: true, body: undefined };
	if (!response.ok)
		throw new UsageError(response.status >= 500 || response.status === 429 ? "unreachable" : "unexpected");
	try {
		return { forbidden: false, body: await response.json() };
	} catch {
		throw new UsageError("unexpected");
	}
}

const get = async (url: string, headers: Record<string, string>) => (await request(url, headers)).body;

export async function readClaude(access: string): Promise<Usage> {
	return claudeUsage(
		await get("https://api.anthropic.com/api/oauth/usage", {
			Authorization: `Bearer ${access}`,
			"anthropic-beta": "oauth-2025-04-20",
		}),
	);
}

/** `token` is the GitHub token (the credential's `refresh`), not the short-lived Copilot one. */
export async function readCopilot(token: string, enterprise: string | undefined): Promise<Usage> {
	return copilotUsage(
		await get(`https://api.${enterprise || "github.com"}/copilot_internal/user`, {
			Authorization: `token ${token}`,
			Accept: "application/json",
			"User-Agent": "GitHubCopilotChat/0.35.0",
		}),
	);
}
