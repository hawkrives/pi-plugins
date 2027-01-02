// Where the web addresses stand in a message as it was written (`addresses-said.ts` makes them links). Pure, so tests
// read it without a page.
const CODE = /```[\s\S]*?(?:```|$)|(`+)(?!`)[^\n]*?[^`]\1(?!`)/g;
/** From its scheme on, at the start of a word. */
const ADDRESS = /(?<![\p{L}\p{N}_/=.-])https?:\/\/[^\s<>"`、。，！？；：）」』】]+/giu;

type Span = { readonly from: number; readonly to: number };

/** Where web addresses stand in `text`, outside its code. */
export function addressesIn(text: string): readonly Span[] {
	const code = [...text.matchAll(CODE)].map((each) => ({ from: each.index, to: each.index + each[0].length }));
	return [...text.matchAll(ADDRESS)].flatMap(({ 0: found, index: from }) => {
		if (code.some((each) => from >= each.from && from < each.to)) return [];
		const address = trimmed(found);
		return URL.parse(address) === null ? [] : [{ from, to: from + address.length }];
	});
}

/** Without what ends the sentence around it: a stop, or a bracket that opened before it. */
function trimmed(address: string): string {
	let end = address.length;
	for (; end > 0; end--) {
		const last = address[end - 1] ?? "";
		if (/[.,;:!?'*…]/.test(last)) continue;
		const opens = { ")": "(", "]": "[", "}": "{" }[last];
		const rest = address.slice(0, end);
		if (opens === undefined || rest.split(opens).length >= rest.split(last).length) break;
	}
	return address.slice(0, end);
}
