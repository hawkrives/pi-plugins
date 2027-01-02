// Two Pis on this machine that sync their ideas, for the tests.

import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../../tasks/contract.ts";
import { clone, sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { IdeasKind } from "../contract.ts";

const ideasOf = (found: Reference<typeof IdeasKind.contract>) => withTicks(found, "manage")!;
const tasksOf = (found: Reference<typeof TasksKind.contract>) => withTicks(found, "manage")!;
export type Ideas = ReturnType<typeof ideasOf>;

/** What an owner's page reaches on `server`, its tasks looking in `dir`. */
export async function reached(server: TestServer, ctx: Ctx<PiRoamPrincipal>, dir: string) {
	const thing = (name: string) =>
		server.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: name as never })).thing;
			return until(seeded, (id) => id !== "", within(name, root));
		}, context);
	await thing(FileVaultKind.name);
	const at = async (name: string) => ({ workspace: PI_WORKSPACE, thing: (await thing(name)) as never });
	const ideas = ideasOf(await ctx.get(IdeasKind.contract, await at(IdeasKind.name)));
	const tasks = tasksOf(await ctx.get(TasksKind.contract, await at(TasksKind.name)));
	await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
	return { ideas, tasks };
}

/**
 * A clone in `dir` whose remote is `project`'s, by ssh. The `ssh` it uses runs what it is asked on a folder here, so a
 * task can fetch from it.
 */
export function cloneOf(dir: string, project: string): string {
	const [host = "", ...rest] = project.split("/");
	const name = rest.at(-1)!;
	const path = clone(dir, name);
	const ssh = join(dir, `ssh-${name}`);
	writeFileSync(ssh, `#!/bin/sh\nexec "\${2%% *}" "${join(dir, "remotes", `${name}.git`)}"\n`, { mode: 0o755 });
	sh(path, "git", "config", "core.sshCommand", ssh);
	sh(path, "git", "config", "ssh.variant", "simple");
	sh(path, "git", "remote", "set-url", "origin", `git@${host}:${rest.join("/")}.git`);
	sh(path, "git", "fetch", "origin");
	return path;
}

type Person = Awaited<ReturnType<typeof owner>>;
export type Machine = Awaited<ReturnType<typeof reached>> & {
	readonly server: TestServer;
	readonly dir: string;
	/** Who is signed in. */
	readonly person: Person;
};

/** Runs `work` with main and the other machine, each with a person signed in; neither is paired yet. */
export async function twoPis(
	work: (main: Machine, mac: Machine, ctx: { main: Ctx<PiRoamPrincipal>; mac: Ctx<PiRoamPrincipal> }) => Promise<void>,
): Promise<void> {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-pair-")));
	const opened: TestServer[] = [];
	const open = async (name: string) => {
		const own = join(dir, name);
		mkdirSync(own);
		const plugins = [...(await installed(own, ["jj", "tasks", "ideas"])), TEST_MODEL_PROVIDER];
		const server = await testServer({ plugins }, context);
		opened.push(server);
		return { server, dir: own, person: await owner(server, context) };
	};
	try {
		const [main, mac] = [await open("main"), await open("mac")];
		const as = ({ server, person }: typeof main) => server.client(person, context);
		await (await as(main)).root(async (atMain) => {
			await (await as(mac)).root(async (atMac) => {
				await work(
					{ ...main, ...(await reached(main.server, atMain, main.dir)) },
					{ ...mac, ...(await reached(mac.server, atMac, mac.dir)) },
					{ main: atMain, mac: atMac },
				);
			}, context);
		}, context);
	} finally {
		for (const server of opened) await server.close(context);
		await rm(dir, { recursive: true, force: true });
	}
}
