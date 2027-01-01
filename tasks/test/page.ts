// A Tasks page for the browser tests, and what its owner does beside it.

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
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TasksKind } from "../contract.ts";
import { installed } from "./installed.ts";

export const VIEW = { width: 1280, height: 900, phone: false };
export const skip = process.env.CHROMIUM_BIN === undefined ? "CHROMIUM_BIN isn't set" : false;

/** A page signed in as the owner, on a server with jj, tasks and the test model. */
export async function opened(dir: string, more: readonly string[] = []): Promise<OpenedPage> {
	const plugins = [...(await installed(dir, ["jj", "tasks", ...more])), TEST_MODEL_PROVIDER];
	return openPage({ plugins, as: owner, viewport: VIEW }, context);
}

/** A model provider in Pi whose sessions answer with `script`; its id. */
export async function provider({ server, as }: OpenedPage, script: readonly string[], name = "Faux") {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	return testModelProvider(server, { workspace: pi, by: as, script: [...script], name }, context);
}

const manageOf = (found: Reference<typeof TasksKind.contract>) => withTicks(found, "manage")!;

/** Runs `work` as the signed-in owner, the tasks set to look in `dir`. */
export async function asOwner(
	dir: string,
	page: OpenedPage,
	work?: (tasks: ReturnType<typeof manageOf>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const { server } = page;
	const thing = await server.host.root(async (root) => {
		const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
		return until(seeded, (id) => id !== "", within("the tasks", root));
	}, context);
	await (await server.client(page.as, context)).root(async (ctx) => {
		const tasks = manageOf(await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never }));
		await tasks.configure({ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "task/{task}" }, ctx);
		await work?.(tasks, ctx);
	}, context);
}
