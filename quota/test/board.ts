// The quota board on a test server, as an owner holds it.

import type { Context } from "@earendil-works/pi-roam/v1";
import { until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind } from "../contract.ts";

/** The board's id, once it and the file vault are made (a sign-in before the vault is refused). */
export async function board(server: TestServer, context: Context): Promise<string> {
	return server.host.root(async (root) => {
		const vault = (await root.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", root));
		const seeded = (await root.get(OneThing, { kind: BoardKind.name })).thing;
		await until(seeded, (id) => id !== "", within("the board", root));
		return seeded.value as string;
	}, context);
}
