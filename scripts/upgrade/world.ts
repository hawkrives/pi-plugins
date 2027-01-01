// What a plugin's `test/seed.ts` gets. A seed written on main runs under a later copy of this folder, so add to
// `World` and don't change what is there.

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

type Person = Awaited<ReturnType<typeof owner>>;

/** `fetch` as it was before any seed replaced it: seeds run one after another in one process. */
const realFetch = globalThis.fetch;

export type World = {
	/** A folder that both halves see, for clones and such. */
	readonly dir: string;
	readonly server: TestServer;
	/** The machine's owner. */
	readonly person: Person;
	/** The id of the thing its plugin seeds. */
	thing(kind: KindName): Promise<never>;
	/** Runs `use` as the owner's page would. */
	as<T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T>;
	/** Waits until a secret can be kept. */
	vault(): Promise<void>;
	/** The real `fetch`, for a seed's own stand-ins on this machine once another seed has replaced the global one. */
	readonly fetch: typeof globalThis.fetch;
};

export type Seed = {
	/** Writes everything the plugin stores. Runs on the old code. */
	write(world: World): Promise<void>;
	/** Reads what `write` left, and writes again. Runs on the new code, on the same data. */
	check(world: World): Promise<void>;
};

export async function worldOf(server: TestServer, dir: string): Promise<World> {
	const person = await owner(server, context);
	const thing = (kind: KindName) =>
		server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind })).thing;
			return until(seeded, (id) => id !== "", within(kind, root));
		}, context);
	return {
		dir,
		server,
		person,
		fetch: realFetch,
		thing: (kind) => thing(kind) as Promise<never>,
		as: async (use) => (await server.client(person, context)).root(use, context),
		vault: async () => {
			await thing(FileVaultKind.name);
		},
	};
}
