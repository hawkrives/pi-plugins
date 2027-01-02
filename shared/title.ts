// A title a small model gives a piece of work: which model reads it, and what of the answer is kept.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";

/** Leaves room in a task's folder name (60 characters) for the number a name in use gets. */
const TITLE_MAX = 50;

/** The name `text` gives: its first line that says something, without Markdown's marks, cut between words. */
export function titleOf(text: string): string {
	const line = text.split("\n").find((each) => each.trim() !== "") ?? "";
	const words = line
		.replace(/[\s\p{Cc}]+/gu, " ")
		.replace(/^[\s#>*_`"'“”-]+/, "")
		.replace(/[\s*_`"'“”.,:;]+$/, "");
	const characters = Array.from(words);
	if (characters.length <= TITLE_MAX) return words;
	const cut = characters.slice(0, TITLE_MAX + 1).join("");
	const space = cut.lastIndexOf(" ");
	return space > 0 ? cut.slice(0, space) : characters.slice(0, TITLE_MAX).join("");
}

/**
 * The small model that names work run on `chosen`: the newest Haiku of its provider (the dearest so far), else that
 * provider's cheapest model. No other provider: the prompt goes only where the person sends it anyway.
 */
export function titleModel(
	rows: readonly ProviderRows[] | undefined,
	chosen: ModelChoice | null,
): ModelChoice | undefined {
	const models = rows?.find((row) => row.provider === chosen?.provider)?.models ?? [];
	const price = (each: (typeof models)[number]) => each.cost.input + each.cost.output;
	const haiku = models.filter((each) => each.model.includes("haiku")).sort((a, b) => price(b) - price(a));
	const small = haiku[0] ?? [...models].sort((a, b) => price(a) - price(b))[0];
	return small === undefined ? undefined : { provider: chosen!.provider, model: small.model, thinking: "off" };
}
