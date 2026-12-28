// MR watch 0.1.1's stored values, declared as it declared them. Never change the shapes.

import { arr, defineFacet, obj, type Schema, unknown } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Board, OldKind, oldPlugin } from "./contract.ts";

type Memory = { tasks: never[]; watches: never[] };

const MemoryValue = oldPlugin.thingValue(OldKind, "memory", {
	version: 1,
	schema: obj({ tasks: arr(unknown()), watches: arr(unknown()) }) as unknown as Schema<Memory>,
	empty: { tasks: [], watches: [] },
});
const BoardValue = oldPlugin.thingValue(OldKind, "board", {
	version: 1,
	schema: Board,
	empty: { rows: [], ready: [], problems: [] },
});

export default defineFacet((host) => {
	thingServer(host, OldKind, {
		values: [MemoryValue, BoardValue],
		implement: ({ thing, self }) => {
			const memory = MemoryValue.at(self, thing);
			const board = BoardValue.at(self, thing);
			return {
				board: () => board.value,
				check: async (next, ctx) => {
					await memory.update(() => JSON.parse(next.memory), ctx);
					await board.update(() => JSON.parse(next.board), ctx);
					return null;
				},
			};
		},
	});
});
