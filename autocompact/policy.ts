// Pure auto-compaction policy logic: parsing /autocompact arguments, mapping window sizes to Durable's
// `CompactionSettings` (`reserveTokens`, `keepRecentTokens`, `backgroundTokens`), and resolving effective thresholds.

import type { CompactionSettings } from "@earendil-works/pi-roam/v1/sessions";

/** Durable's built-in compaction defaults (`pi-durable/src/harness/agent.ts`). */
export const DEFAULT_RESERVE_TOKENS = 16_384;
export const DEFAULT_KEEP_RECENT_TOKENS = 20_000;
export const DEFAULT_BACKGROUND_TOKENS = 32_768;

/** Claude Code's minimum auto-compact window in tokens (`100k`). */
export const MIN_WINDOW_TOKENS = 100_000;

/** Preset window choices offered in the UI. */
export const WINDOW_PRESETS = [200_000, 400_000, 1_000_000] as const;

export type AutocompactRule = {
	readonly enabled?: boolean | undefined;
	readonly window?: number | "auto" | undefined;
	readonly keepRecentTokens?: number | undefined;
	readonly backgroundTokens?: number | undefined;
};

export type AutocompactDefaults = AutocompactRule & {
	readonly modelOverrides?: Readonly<Record<string, AutocompactRule>> | undefined;
};

export type ParsedAutocompactArg =
	| { readonly kind: "open" }
	| { readonly kind: "auto" }
	| { readonly kind: "enabled"; readonly enabled: boolean }
	| { readonly kind: "window"; readonly tokens: number }
	| { readonly kind: "error"; readonly message: string };

/** Parses `/autocompact` argument text (`""`, `"auto"`, `"off"`, `"on"`, `"200k"`, `"1m"`, `"200000"`). */
export function parseAutocompactArg(raw: string): ParsedAutocompactArg {
	const trimmed = raw.trim();
	if (trimmed === "") return { kind: "open" };
	const lower = trimmed.toLowerCase();
	if (lower === "auto" || lower === "default" || lower === "reset") return { kind: "auto" };
	if (lower === "off" || lower === "disable" || lower === "disabled") return { kind: "enabled", enabled: false };
	if (lower === "on" || lower === "enable" || lower === "enabled") return { kind: "enabled", enabled: true };

	const normalized = lower.replace(/,/g, "");
	const match = /^(\d+(?:\.\d+)?)\s*([km])?$/.exec(normalized);
	if (match === null) {
		return {
			kind: "error",
			message: `Couldn't parse ${JSON.stringify(trimmed)}. Use "auto", "off", "on", or a token size of at least 100k (e.g. 200k, 1m).`,
		};
	}
	const num = Number(match[1]);
	const suffix = match[2];
	const multiplier = suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1;
	const tokens = Math.round(num * multiplier);
	if (!Number.isSafeInteger(tokens) || tokens < MIN_WINDOW_TOKENS) {
		return {
			kind: "error",
			message: `Auto-compact window must be at least ${formatTokens(MIN_WINDOW_TOKENS)} (${MIN_WINDOW_TOKENS.toLocaleString()} tokens).`,
		};
	}
	return { kind: "window", tokens };
}

/**
 * Converts a target auto-compact window (in tokens) into Durable's `reserveTokens` for a model with `contextWindow`.
 * `blocking = contextWindow - reserveTokens`, so capping at `window` sets `reserveTokens = contextWindow - effective + baseReserve`.
 */
export function windowToReserveTokens(
	window: number,
	contextWindow: number,
	baseReserve = DEFAULT_RESERVE_TOKENS,
): number {
	const effective = Math.min(window, contextWindow);
	return Math.max(baseReserve, contextWindow - effective + baseReserve);
}

/** Inverse of `windowToReserveTokens`: recovers the effective window from `reserveTokens` and `contextWindow`. */
export function reserveTokensToWindow(
	reserveTokens: number | undefined,
	contextWindow: number,
	baseReserve = DEFAULT_RESERVE_TOKENS,
): number {
	if (reserveTokens === undefined) return contextWindow;
	return Math.max(0, contextWindow - (reserveTokens - baseReserve));
}

/** Formats a token count concisely (`200K`, `1M`, `183.6K`). */
export function formatTokens(tokens: number): string {
	if (tokens >= 1_000_000) {
		const m = tokens / 1_000_000;
		return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
	}
	if (tokens >= 1_000) {
		const k = tokens / 1_000;
		return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
	}
	return String(tokens);
}

export type PolicySource = "model" | "conversation" | "defaults-model" | "defaults" | "builtin";

export type EffectivePolicy = {
	readonly enabled: boolean;
	readonly window: number | undefined;
	readonly reserveTokens: number;
	readonly keepRecentTokens: number;
	readonly backgroundTokens: number;
	readonly blockingThreshold: number | undefined;
	readonly backgroundThreshold: number | undefined;
	readonly source: PolicySource;
};

/** Converts an `AutocompactRule` to a Durable `CompactionSettings` patch for `contextWindow`. */
export function ruleToPolicy(
	rule: AutocompactRule,
	contextWindow: number | undefined,
): Omit<CompactionSettings, "modelOverrides"> {
	const out: {
		enabled?: boolean;
		reserveTokens?: number;
		keepRecentTokens?: number;
		backgroundTokens?: number;
	} = {};
	if (rule.enabled !== undefined) out.enabled = rule.enabled;
	if (rule.window === "auto") {
		out.reserveTokens = DEFAULT_RESERVE_TOKENS;
	} else if (typeof rule.window === "number" && contextWindow !== undefined && contextWindow > 0) {
		out.reserveTokens = windowToReserveTokens(rule.window, contextWindow);
	}
	if (rule.keepRecentTokens !== undefined) out.keepRecentTokens = rule.keepRecentTokens;
	if (rule.backgroundTokens !== undefined) out.backgroundTokens = rule.backgroundTokens;
	return out;
}

/** Converts `AutocompactDefaults` into Durable `CompactionSettings` for a conversation. */
export function defaultsToCompactionSettings(
	defaults: AutocompactDefaults,
	contextWindowForModel: (modelKey: string) => number | undefined,
	activeModelKey?: string,
): CompactionSettings {
	const base = ruleToPolicy(
		defaults,
		activeModelKey === undefined ? undefined : contextWindowForModel(activeModelKey),
	);
	const overrides: Record<string, Omit<CompactionSettings, "modelOverrides">> = {};
	if (defaults.modelOverrides !== undefined) {
		for (const [key, rule] of Object.entries(defaults.modelOverrides)) {
			const patch = ruleToPolicy(rule, contextWindowForModel(key));
			if (Object.keys(patch).length > 0) overrides[key] = patch;
		}
	}
	return {
		...base,
		...(Object.keys(overrides).length > 0 ? { modelOverrides: overrides } : {}),
	};
}

/** Resolves the effective compaction policy and thresholds for display or agent inspection. */
export function resolveEffectivePolicy(input: {
	readonly contextWindow: number | undefined;
	readonly modelKey: string | undefined;
	readonly conversation: CompactionSettings | null | undefined;
	readonly defaults: AutocompactDefaults | undefined;
}): EffectivePolicy {
	const { contextWindow, modelKey, conversation, defaults } = input;
	const convModel = modelKey === undefined ? undefined : conversation?.modelOverrides?.[modelKey];
	const defModel = modelKey === undefined ? undefined : defaults?.modelOverrides?.[modelKey];

	const enabled =
		convModel?.enabled ??
		(conversation?.enabled === false ? false : conversation?.enabled) ??
		defModel?.enabled ??
		defaults?.enabled ??
		true;

	const reserveFromRule = (rule: AutocompactRule | undefined): number | undefined => {
		if (rule?.window === "auto") return DEFAULT_RESERVE_TOKENS;
		if (typeof rule?.window === "number" && contextWindow !== undefined && contextWindow > 0) {
			return windowToReserveTokens(rule.window, contextWindow);
		}
		return undefined;
	};

	const reserveTokens =
		convModel?.reserveTokens ??
		conversation?.reserveTokens ??
		reserveFromRule(defModel) ??
		reserveFromRule(defaults) ??
		DEFAULT_RESERVE_TOKENS;

	const keepRecentTokens =
		convModel?.keepRecentTokens ??
		conversation?.keepRecentTokens ??
		defModel?.keepRecentTokens ??
		defaults?.keepRecentTokens ??
		DEFAULT_KEEP_RECENT_TOKENS;

	const backgroundTokens =
		convModel?.backgroundTokens ??
		conversation?.backgroundTokens ??
		defModel?.backgroundTokens ??
		defaults?.backgroundTokens ??
		DEFAULT_BACKGROUND_TOKENS;

	const source: PolicySource =
		convModel !== undefined && Object.keys(convModel).length > 0
			? "model"
			: conversation !== undefined && conversation !== null && hasDirectPolicy(conversation)
				? "conversation"
				: defModel !== undefined && Object.keys(defModel).length > 0
					? "defaults-model"
					: defaults !== undefined && hasDirectPolicy(defaults)
						? "defaults"
						: "builtin";

	const window = contextWindow === undefined ? undefined : reserveTokensToWindow(reserveTokens, contextWindow);
	const blockingThreshold =
		contextWindow === undefined || contextWindow <= 0 ? undefined : Math.max(0, contextWindow - reserveTokens);
	const backgroundThreshold =
		blockingThreshold === undefined || backgroundTokens <= 0
			? undefined
			: Math.max(0, blockingThreshold - backgroundTokens);

	return {
		enabled,
		window,
		reserveTokens,
		keepRecentTokens,
		backgroundTokens,
		blockingThreshold,
		backgroundThreshold,
		source,
	};
}

function hasDirectPolicy(value: {
	readonly enabled?: boolean | undefined;
	readonly reserveTokens?: number | undefined;
	readonly keepRecentTokens?: number | undefined;
	readonly backgroundTokens?: number | undefined;
	readonly window?: number | "auto" | undefined;
}): boolean {
	return (
		value.enabled !== undefined ||
		value.reserveTokens !== undefined ||
		value.keepRecentTokens !== undefined ||
		value.backgroundTokens !== undefined ||
		value.window !== undefined
	);
}

/** Updates `CompactionSettings` for a single model or conversation-wide, returning `null` when empty. */
export function applyCompactionChange(
	current: CompactionSettings | null | undefined,
	change: {
		readonly scope: "model" | "conversation";
		readonly modelKey?: string | undefined;
		readonly contextWindow?: number | undefined;
		readonly window?: number | "auto" | undefined;
		readonly enabled?: boolean | undefined;
		readonly keepRecentTokens?: number | undefined;
		readonly backgroundTokens?: number | undefined;
	},
): CompactionSettings | null {
	const base: {
		enabled?: boolean;
		reserveTokens?: number;
		keepRecentTokens?: number;
		backgroundTokens?: number;
		modelOverrides?: Record<string, Partial<CompactionSettings>>;
	} = current ? structuredClone(current) : {};

	const applyTo = (target: {
		enabled?: boolean;
		reserveTokens?: number;
		keepRecentTokens?: number;
		backgroundTokens?: number;
	}) => {
		if (change.enabled !== undefined) target.enabled = change.enabled;
		if (change.window === "auto") {
			delete target.reserveTokens;
		} else if (typeof change.window === "number") {
			if (change.contextWindow !== undefined && change.contextWindow > 0) {
				target.reserveTokens = windowToReserveTokens(change.window, change.contextWindow);
			}
		}
		if (change.keepRecentTokens !== undefined) target.keepRecentTokens = change.keepRecentTokens;
		if (change.backgroundTokens !== undefined) target.backgroundTokens = change.backgroundTokens;
	};

	if (change.scope === "model" && change.modelKey !== undefined) {
		const overrides = base.modelOverrides ?? {};
		const entry = { ...(overrides[change.modelKey] ?? {}) };
		applyTo(entry);
		if (Object.keys(entry).length === 0) {
			delete overrides[change.modelKey];
		} else {
			overrides[change.modelKey] = entry;
		}
		if (Object.keys(overrides).length === 0) {
			delete base.modelOverrides;
		} else {
			base.modelOverrides = overrides;
		}
	} else {
		applyTo(base);
	}

	const hasOverrides = base.modelOverrides !== undefined && Object.keys(base.modelOverrides).length > 0;
	if (!hasDirectPolicy(base) && !hasOverrides) return null;
	return base;
}
