import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildClaudeCodeCompactPrompt, extractClaudeCodeSummary } from "../prompt.ts";

describe("Claude Code compact prompt", () => {
	it("includes all 9 sections and optional compact instructions", () => {
		const prompt = buildClaudeCodeCompactPrompt(
			[
				{ role: "user", content: [{ type: "text", text: "Fix the auth bug" }], timestamp: 1 },
				{
					role: "assistant",
					content: [{ type: "text", text: "Let me check auth.ts" }],
					api: "anthropic-messages",
					provider: "anthropic",
					model: "claude-opus-4-6",
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
					},
					stopReason: "stop",
					timestamp: 2,
				},
			],
			"Focus on TypeScript types",
		);
		assert.match(prompt, /1\. Primary Request and Intent:/);
		assert.match(prompt, /6\. All user messages:/);
		assert.match(prompt, /9\. Optional Next Step:/);
		assert.match(prompt, /## Compact Instructions\nFocus on TypeScript types/);
		assert.match(prompt, /\[User\]: Fix the auth bug/);
	});

	it("strips <analysis> scratchpad and extracts <summary>", () => {
		const raw = `<analysis>
Thinking through every message...
</analysis>

<summary>
1. Primary Request and Intent:
   Fix auth bug.
</summary>`;
		assert.equal(extractClaudeCodeSummary(raw), "1. Primary Request and Intent:\n   Fix auth bug.");
	});
});
