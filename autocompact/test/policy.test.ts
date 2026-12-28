import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	applyCompactionChange,
	DEFAULT_BACKGROUND_TOKENS,
	DEFAULT_KEEP_RECENT_TOKENS,
	DEFAULT_RESERVE_TOKENS,
	defaultsToCompactionSettings,
	formatTokens,
	parseAutocompactArg,
	reserveTokensToWindow,
	resolveEffectivePolicy,
	windowToReserveTokens,
} from "../policy.ts";

describe("parseAutocompactArg", () => {
	it("parses empty string as open", () => {
		assert.deepEqual(parseAutocompactArg(""), { kind: "open" });
		assert.deepEqual(parseAutocompactArg("   "), { kind: "open" });
	});

	it("parses keywords", () => {
		assert.deepEqual(parseAutocompactArg("auto"), { kind: "auto" });
		assert.deepEqual(parseAutocompactArg("DEFAULT"), { kind: "auto" });
		assert.deepEqual(parseAutocompactArg("off"), { kind: "enabled", enabled: false });
		assert.deepEqual(parseAutocompactArg("on"), { kind: "enabled", enabled: true });
	});

	it("parses k/m/raw token sizes >= 100k", () => {
		assert.deepEqual(parseAutocompactArg("200k"), { kind: "window", tokens: 200_000 });
		assert.deepEqual(parseAutocompactArg("1M"), { kind: "window", tokens: 1_000_000 });
		assert.deepEqual(parseAutocompactArg("0.5m"), { kind: "window", tokens: 500_000 });
		assert.deepEqual(parseAutocompactArg("250,000"), { kind: "window", tokens: 250_000 });
	});

	it("rejects sizes below 100k or invalid strings", () => {
		assert.equal(parseAutocompactArg("50k").kind, "error");
		assert.equal(parseAutocompactArg("99999").kind, "error");
		assert.equal(parseAutocompactArg("nonsense").kind, "error");
	});
});

describe("windowToReserveTokens & reserveTokensToWindow", () => {
	it("maps 200k window on a 1M model and recovers 200k", () => {
		const reserve = windowToReserveTokens(200_000, 1_000_000);
		assert.equal(reserve, 816_384);
		assert.equal(reserveTokensToWindow(reserve, 1_000_000), 200_000);
	});

	it("clamps window larger than contextWindow to base reserve", () => {
		assert.equal(windowToReserveTokens(1_000_000, 200_000), DEFAULT_RESERVE_TOKENS);
	});
});

describe("resolveEffectivePolicy & applyCompactionChange", () => {
	it("resolves built-in defaults when nothing is set", () => {
		const res = resolveEffectivePolicy({
			contextWindow: 1_000_000,
			modelKey: "anthropic/claude-opus-4-6",
			conversation: undefined,
			defaults: undefined,
		});
		assert.equal(res.enabled, true);
		assert.equal(res.window, 1_000_000);
		assert.equal(res.reserveTokens, DEFAULT_RESERVE_TOKENS);
		assert.equal(res.keepRecentTokens, DEFAULT_KEEP_RECENT_TOKENS);
		assert.equal(res.backgroundTokens, DEFAULT_BACKGROUND_TOKENS);
		assert.equal(res.blockingThreshold, 1_000_000 - DEFAULT_RESERVE_TOKENS);
		assert.equal(res.source, "builtin");
	});

	it("applies model-scoped window override and clears back to null", () => {
		const updated = applyCompactionChange(undefined, {
			scope: "model",
			modelKey: "anthropic/claude-opus-4-6",
			contextWindow: 1_000_000,
			window: 200_000,
		});
		assert.deepEqual(updated, {
			modelOverrides: {
				"anthropic/claude-opus-4-6": { reserveTokens: 816_384 },
			},
		});
		const cleared = applyCompactionChange(updated, {
			scope: "model",
			modelKey: "anthropic/claude-opus-4-6",
			contextWindow: 1_000_000,
			window: "auto",
		});
		assert.equal(cleared, null);
	});

	it("converts workspace defaults to CompactionSettings", () => {
		const settings = defaultsToCompactionSettings(
			{ window: 200_000, keepRecentTokens: 15_000, backgroundTokens: 0 },
			() => 1_000_000,
			"anthropic/claude-opus-4-6",
		);
		assert.deepEqual(settings, {
			reserveTokens: 816_384,
			keepRecentTokens: 15_000,
			backgroundTokens: 0,
		});
	});

	it("formats tokens concisely", () => {
		assert.equal(formatTokens(200_000), "200K");
		assert.equal(formatTokens(1_000_000), "1M");
		assert.equal(formatTokens(183_616), "183.6K");
	});
});
