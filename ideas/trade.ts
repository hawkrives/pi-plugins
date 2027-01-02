// One sync, from the machine that asks: it tells main what changed here and takes what changed there, until neither has
// anything new to say.

import type { Answered, Asked, Terms, Told } from "./synced.ts";

/** How much of main's count this machine has. */
export type Place = { readonly since: number; readonly run: string };

export type Trade = {
	/** What `repos` are called here. */
	readonly terms: (repos: readonly string[]) => Promise<Terms>;
	readonly ask: (terms: Terms, skip: readonly string[]) => Promise<Told>;
	readonly send: (asked: Asked) => Promise<Answered>;
	readonly take: (terms: Terms, answered: Answered, told: readonly string[]) => Promise<void>;
	/** Keeps `place`: what came before it is never asked for again. */
	readonly keep: (place: Place) => Promise<void>;
};

/** Messages in one sync. Past it the rest waits for the next. */
const ROUNDS = 100;

/** The ideas that main didn't take. */
export async function trade(from: Place, { terms, ask, send, take, keep }: Trade): Promise<readonly string[]> {
	let place = from;
	const refused = new Set<string>();
	for (let round = 0; round < ROUNDS; round++) {
		const { more, ...told } = await ask(await terms([]), [...refused]);
		// Nothing new of either: main was asked once at least.
		if (round > 0 && !more && told.changes.length === 0 && told.leaving.length === 0) {
			break;
		}
		let answered = await send({ ...told, ...place });
		for (;;) {
			for (const idea of answered.refused) refused.add(idea);
			const repos = answered.changes.flatMap(({ now }) => now.flatMap((idea) => idea.repos));
			await take(await terms(repos), answered, told.leaving);
			place = { since: answered.upTo, run: answered.run };
			await keep(place);
			if (!answered.more) break;
			answered = await send({ changes: [], leaving: [], conflicts: told.conflicts, ...place });
		}
	}
	return [...refused];
}
