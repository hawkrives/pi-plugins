import { BACKGROUND_CONTEXT, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { Seed, World } from "../../scripts/upgrade/world.ts";
import { BoardKind } from "../contract.ts";
import { FLOW } from "../flows.ts";

async function signIn(w: World, alreadyIn: boolean): Promise<void> {
	await w.vault();
	const thing = await w.thing(BoardKind.name);
	const attempt = await w.server.host.root(async (root) => {
		const signIns = await root.get(CredentialSignIns, { person: w.person.person });
		const credential = { type: "oauth" as const, access: "a", refresh: "r", expires: Date.now() + 3_600_000 };
		return signIns.hold({ flow: FLOW as never, credential }, root);
	}, BACKGROUND_CONTEXT);
	await w.as(async (ctx) => {
		const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing });
		const ref = withTicks(found, "manage")!;
		await until(ref.status, (now) => now.signedIn === alreadyIn, within("the stored status", ctx));
		// A second sign-in reads the first one's token to remove it.
		await ref.signIn({ attempt }, ctx);
		await until(ref.status, (now) => now.signedIn, within("signed in", ctx));
	});
}

export default {
	write: (w) => signIn(w, false),
	check: (w) => signIn(w, true),
} satisfies Seed;
