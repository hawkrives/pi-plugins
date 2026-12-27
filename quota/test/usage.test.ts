import assert from "node:assert/strict";
import { test } from "node:test";
import { claudeUsage, copilotUsage } from "../usage.ts";

test("claude: every entry with a utilization", () => {
	const { limits } = claudeUsage({
		five_hour: { utilization: 12, resets_at: "2030-01-01T00:00:00Z" },
		seven_day_opus: null,
		extra_usage: { is_enabled: false, utilization: null },
	});
	assert.deepEqual(limits, [{ name: "5-hour limit", used: 12, detail: "", resetsAt: Date.parse("2030-01-01") }]);
	assert.throws(() => claudeUsage({ error: "no" }), /unexpected/);
});

test("copilot: paid snapshots and free quotas", () => {
	const paid = copilotUsage({
		copilot_plan: "individual",
		quota_reset_date: "2030-02-01",
		quota_snapshots: {
			chat: { unlimited: true },
			premium_interactions: { entitlement: 300, remaining: 270, percent_remaining: 90 },
		},
	});
	assert.deepEqual(
		paid.limits.map((l) => [l.name, l.used, l.detail]),
		[
			["Chat", null, ""],
			["Premium requests", 10, "30 / 300"],
		],
	);
	const free = copilotUsage({ limited_user_quotas: { chat: 40 }, monthly_quotas: { chat: 50 } });
	assert.deepEqual([free.limits[0]?.used, free.limits[0]?.detail], [20, "10 / 50"]);
	assert.throws(() => copilotUsage({}), /unexpected/);
});
