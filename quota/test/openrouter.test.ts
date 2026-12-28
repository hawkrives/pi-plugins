import assert from "node:assert/strict";
import { test } from "node:test";
import { creditsInfo, keyInfo, nextReset } from "../openrouter.ts";

const at = (text: string) => Date.parse(text);

test("a limit resets at UTC midnight, on Monday or on the first", () => {
	// A Sunday, a Monday, and the last day of a year.
	assert.equal(nextReset("daily", at("2030-01-06T23:59:00Z")), at("2030-01-07T00:00:00Z"));
	assert.equal(nextReset("weekly", at("2030-01-06T12:00:00Z")), at("2030-01-07T00:00:00Z"));
	assert.equal(nextReset("weekly", at("2030-01-07T00:00:00Z")), at("2030-01-14T00:00:00Z"));
	assert.equal(nextReset("monthly", at("2030-12-31T12:00:00Z")), at("2031-01-01T00:00:00Z"));
	assert.equal(nextReset(null, at("2030-01-01T00:00:00Z")), null);
});

test("a key: its use, and its limit's use from what remains, not from all it ever used", () => {
	const data = { usage: 500, usage_daily: 0.5, usage_weekly: 2, usage_monthly: 8, limit: 20, limit_remaining: 8 };
	const found = keyInfo({ data: { ...data, limit_reset: "monthly" } }, at("2030-01-15T00:00:00Z"));
	assert.deepEqual(found, {
		management: false,
		today: 0.5,
		week: 2,
		month: 8,
		limit: { amount: 20, used: 12, resetsAt: at("2030-02-01T00:00:00Z") },
	});
	assert.equal(keyInfo({ data: { ...data, limit: null, is_management_key: true } }, 0).limit, null);
	assert.throws(() => keyInfo({ data: { ...data, limit_remaining: null } }, 0), /unexpected/);
	assert.throws(() => keyInfo({ data: {} }, 0), /unexpected/);
});

test("credits: what is left, and the grants apart", () => {
	assert.deepEqual(creditsInfo({ data: { total_credits: 100, total_usage: 75 } }), { left: 25, grants: null });
	const granted = creditsInfo({ data: { total_credits: 5, total_usage: 5, grant_credits: 50, grant_usage: 10 } });
	assert.deepEqual(granted, { left: 0, grants: 40 });
	assert.throws(() => creditsInfo({ error: { code: 500 } }), /unexpected/);
});
