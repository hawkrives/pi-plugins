// A review as it is sent: the verdict and every note with the text it is on, as data and as the message the agent reads.
// The page shows the same text before it goes.

export type Verdict = "approved" | "changes";

/** A note as it is sent. `changed`: its lines are those of `round`, and the plan has changed there since. */
export type SentNote = {
	readonly round: number;
	readonly changed: boolean;
	readonly start: number;
	readonly end: number;
	readonly quote: string;
	readonly words: string;
	readonly text: string;
};

export type Review = {
	readonly plan: string;
	readonly name: string;
	readonly round: number;
	readonly verdict: Verdict;
	/** What is said of the whole plan; `""`: nothing. */
	readonly whole: string;
	// Mutable: an entry's data is a `JsonValue`, whose arrays are.
	readonly notes: SentNote[];
};

export const hasNotes = ({ whole, notes }: Pick<Review, "whole" | "notes">) => whole !== "" || notes.length > 0;

/** The review of `plan` with `notes`: those whose text changed first, then in the plan's order. */
export function reviewOf(
	{ plan, name, round }: Pick<Review, "plan" | "name" | "round">,
	{
		verdict,
		whole,
		notes,
	}: { readonly verdict: Verdict; readonly whole: string; readonly notes: readonly Omit<SentNote, "changed">[] },
): Review {
	const sent = notes
		.map(({ round: of, start, end, quote, words, text }) => ({
			...{ round: of, changed: of !== round, start, end },
			...{ quote, words, text },
		}))
		.sort((a, b) => Number(b.changed) - Number(a.changed) || a.start - b.start || a.end - b.end);
	return { plan, name, round, verdict, whole: whole.trim(), notes: sent };
}

/** The agent's words for it, and what it does next. */
function verdictOf(review: Review): readonly [verdict: string, next: string] {
	if (review.verdict === "changes") {
		return [
			"changes requested",
			"Changes requested. Deal with every note, edit the document, then submit it again.",
		];
	}
	return hasNotes(review)
		? ["approved with notes", "Approved with notes. Go ahead, and apply every note as you go."]
		: ["approved", "Approved. Go ahead with the plan as written."];
}

/** `text` safe inside an attribute or an element: what a person or a plan says can't close the element it is in. */
const escaped = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function reviewText(review: Review): string {
	const [verdict, next] = verdictOf(review);
	const notes = review.notes.map(({ round, changed, start, end, quote, words, text }) =>
		[
			`<note lines="${end > start ? `${start}-${end}` : start}"${changed ? ` round="${round}" changed="true"` : ""}>`,
			`<quote>\n${escaped(quote)}\n</quote>`,
			...(words === "" ? [] : [`<selected>${escaped(words)}</selected>`]),
			`<text>${escaped(text)}</text>`,
			"</note>",
		].join("\n"),
	);
	const of = `document="${escaped(review.plan)}" name="${escaped(review.name)}"`;
	return [
		`<plan-review ${of} round="${review.round}" verdict="${verdict}">`,
		next,
		...(review.whole === "" ? [] : [`<overall>${escaped(review.whole)}</overall>`]),
		...notes,
		"</plan-review>",
	].join("\n");
}
