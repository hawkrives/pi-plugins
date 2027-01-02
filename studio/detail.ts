// How much of a turn a chat shows, which a person sets in Pi for all chats alike.
// The same file in packages/studio, packages/titles.
import { oneOf, plugin } from "@earendil-works/pi-roam/v1";

/**
 * Pi's own setting, as its transcript declares it (`plugins/transcript/detail.ts`), which exports it to no plugin: a
 * copy, held to it by `test/quiet.test.ts`. Should Pi change it, its default is what is read here.
 */
export const DetailLevel = plugin("pi.transcript").preference<1 | 2 | 3 | 4>("detail", {
	version: 1,
	schema: oneOf(1, 2, 3, 4),
	default: 2,
});

/** Whether the person has Pi show all there is: with thinking, or every step. */
export const showsAll = (level: number): boolean => level >= 3;
