// Text a person must see all of before an agent acts on it.

/** Characters that show nothing, or change the order of what does, whatever they stand on. Not U+FE0F. */
const HIDDEN =
	// biome-ignore lint/suspicious/noMisleadingCharacterClass: each character is meant alone.
	/[\u{ad}\u{34f}\u{61c}\u{115f}\u{1160}\u{17b4}\u{17b5}\u{180b}-\u{180f}\u{200b}-\u{200f}\u{2028}-\u{202e}\u{2060}-\u{206f}\u{3164}\u{feff}\u{ffa0}\u{fe00}-\u{fe0e}\u{fff0}-\u{fffb}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/u;
/** Characters drawn only on another: accents, emoji variations and skin tones, a Hangul syllable's vowel and final. */
// biome-ignore lint/suspicious/noMisleadingCharacterClass: each character is meant alone.
const MARK = /[\p{M}\u{fe0f}\u{1161}-\u{11ff}\u{1f3fb}-\u{1f3ff}]/u;
/** The most marks one character may carry: a pile of them can't be read. */
const MAX_MARKS = 4;

/**
 * `text` with control characters escaped, and also those that show nothing or reorder what does. Line breaks stay. For
 * text that a person must see all of before an agent acts on it.
 */
export function revealed(text: string): string {
	let out = "";
	for (const { segment } of new Intl.Segmenter().segment(text)) {
		/** The marks on this cluster's character, once it has one. */
		let marks: number | undefined;
		for (const char of segment) {
			if (char === "\n") {
				out += char;
				marks = undefined;
				continue;
			}
			const mark = MARK.test(char);
			const shows =
				!HIDDEN.test(char) &&
				!/[\p{Cc}\p{Cs}]/u.test(char) &&
				(!mark || (marks !== undefined && marks < MAX_MARKS));
			if (!shows) {
				out += `\\u{${char.codePointAt(0)!.toString(16)}}`;
				continue;
			}
			marks = mark ? marks! + 1 : 0;
			out += char;
		}
	}
	return out;
}
