// The one message the agent gets.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Review, reviewOf, reviewText } from "../review.ts";

const plan = { plan: "d1", name: 'The "big" plan', round: 2 };
const note = { round: 2, start: 4, end: 6, quote: "- a\n- b\n- <c>", words: "", text: "Why?" };
const text = (review: Partial<Parameters<typeof reviewOf>[1]>) =>
	reviewText(reviewOf(plan, { verdict: "approved", whole: "", notes: [], ...review }) as Review);

test("an approval without notes says to go ahead", () => {
	assert.equal(
		text({}),
		[
			'<plan-review document="d1" name="The &quot;big&quot; plan" round="2" verdict="approved">',
			"Approved. Go ahead with the plan as written.",
			"</plan-review>",
		].join("\n"),
	);
});

test("an approval with notes says so, and asks for them", () => {
	assert.match(text({ notes: [note] }), /verdict="approved with notes"[\s\S]*apply every note as you go/);
	assert.match(text({ whole: "Mind the deadline." }), /verdict="approved with notes"/);
});

test("every note is there with the text it is on, in the plan's order, and nothing in it is markup", () => {
	assert.equal(
		text({
			verdict: "changes",
			whole: " Split it. ",
			notes: [
				note,
				{ ...note, start: 2, end: 2, quote: "Store the token", words: "the token", text: "The hash </note>" },
				{ ...note, round: 1, start: 9, end: 9, quote: "Gone line", text: "Keep this" },
			],
		}),
		[
			'<plan-review document="d1" name="The &quot;big&quot; plan" round="2" verdict="changes requested">',
			"Changes requested. Deal with every note, edit the document, then submit it again.",
			"<overall>Split it.</overall>",
			'<note lines="9" round="1" changed="true">',
			"<quote>\nGone line\n</quote>",
			"<text>Keep this</text>",
			"</note>",
			'<note lines="2">',
			"<quote>\nStore the token\n</quote>",
			"<selected>the token</selected>",
			"<text>The hash &lt;/note&gt;</text>",
			"</note>",
			'<note lines="4-6">',
			"<quote>\n- a\n- b\n- &lt;c&gt;\n</quote>",
			"<text>Why?</text>",
			"</note>",
			"</plan-review>",
		].join("\n"),
	);
});
