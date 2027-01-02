import assert from "node:assert/strict";
import { PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { GuardianKind } from "../contract.ts";

const FIRST = { provider: "01900000-0000-7000-8000-000000000001" as never, model: ids.model("small") };

/** Adds a rule, after checking that `before` are there. */
async function add(w: World, before: readonly string[]): Promise<void> {
	const thing = await w.thing(GuardianKind.name);
	await w.as(async (ctx) => {
		const found = await ctx.get(GuardianKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "configure")!;
		await until(ref.rules, (now) => now.length === before.length, within("the stored rules", ctx));
		assert.deepEqual(
			ref.rules.value.map(({ pattern }) => pattern),
			before,
		);
		if (before.length > 0) assert.deepEqual(ref.reviewers.value, { first: FIRST, second: null });
		const rule = {
			id: `rule-${before.length}`,
			tool: "",
			pattern: `push-${before.length}`,
			action: "review",
		} as const;
		await ref.setRules({ rules: [...ref.rules.value, rule] }, ctx);
		await ref.setReviewers({ reviewers: { first: FIRST, second: null } }, ctx);
		await until(ref.rules, (now) => now.length === before.length + 1, within("the new rule", ctx));
	});
}

export default {
	write: (w) => add(w, []),
	check: (w) => add(w, ["push-0"]),
} satisfies Seed;
