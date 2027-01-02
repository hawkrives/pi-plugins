// Reads pull requests, merge requests, and issues for the pane, when it asks, with the logins of `gh` and `glab` on this
// device.

import { type Context, type Ctx, defineFacet, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { admitOwner, type ExecutionEnv, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { gitProjectOf, kindOf, projectOf, runner } from "../shared/forge/device.ts";
import { printable } from "../shared/forge/forge.ts";
import { type Files, type Item, messages, PullReader, type Repository } from "./contract.ts";
import { jobOf } from "./log.ts";
import { GITHUB, GITLAB, type Reads } from "./reads.ts";
import { parseLink } from "./target.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** More folders than this in one aren't looked into for repositories. */
const FOLDERS = 50;
/** The most pages of changed files that are read, 100 in each. */
const PAGES = 5;
/** What is kept of a log: its end, where a failure is told. */
const LOG = 400_000;

const refused = (words: string) => invalid("args", `pulls: ${words}`, { message: messages.message("failed", words) });
const why = (error: unknown) => printable(error instanceof Error ? error.message : String(error));

/** Runs `work`, and says to the person why it failed. */
async function told<T>(work: () => Promise<T>, context: Context): Promise<T> {
	try {
		return await work();
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw refused(why(error));
	}
}

/** The repository whose clone `folder` is, if it is one on a forge that someone signed in to. */
async function repositoryAt(env: ExecutionEnv, folder: string, context: Context): Promise<Repository | undefined> {
	// Most clones here are jj's; one that isn't, and a folder that is no clone, are told apart by asking.
	const project = await projectOf(env, folder, context)
		.catch(() => gitProjectOf(env, folder, context))
		.catch(() => undefined);
	context.abortSignal?.throwIfAborted();
	if (project === undefined) return undefined;
	const forge = await kindOf(env, project.host, context).catch(() => undefined);
	context.abortSignal?.throwIfAborted();
	return forge === undefined ? undefined : { name: folder.split("/").at(-1)!, forge, ...project };
}

async function repositoriesIn(env: ExecutionEnv, folder: string, context: Context): Promise<Repository[]> {
	const own = await repositoryAt(env, folder, context);
	if (own !== undefined) return [own];
	const listed = await env.listDir(folder, context);
	if (!listed.ok) return [];
	const folders = listed.value.filter((each) => each.kind === "directory" && !each.name.startsWith("."));
	const found = await Promise.all(
		folders.slice(0, FOLDERS).map(async ({ name }) => {
			const inside = await env.listDir(`${folder}/${name}`, context);
			const clone = inside.ok && inside.value.some((each) => each.name === ".jj" || each.name === ".git");
			return clone ? repositoryAt(env, `${folder}/${name}`, context) : undefined;
		}),
	);
	return found.filter((each) => each !== undefined).sort((a, b) => a.name.localeCompare(b.name));
}

export default defineFacet((host) => {
	host.serve(
		PullReader,
		(_params, _principal, _admitted, self) => {
			const machines = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			/** This device's id, and how programs are run on it. */
			const device = (ctx: ServerCtx): Promise<{ machine: MachineId; env: ExecutionEnv }> =>
				runtime.value.host.root(async (root) => {
					const things = await root.get(Things, {});
					const machine = (await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
					const reached = await reachMachine(things, machines.value, await things.pi({}, root), machine, root);
					if (reached === undefined) throw new Error("this device can't be reached");
					return { machine, env: reached.env };
				}, ctx);
			/** How `host`'s forge is asked; refused when nobody is signed in to it. */
			const reads = async (name: string, ctx: ServerCtx): Promise<Reads> => {
				const { env } = await device(ctx);
				const forge = await kindOf(env, name, ctx);
				return (forge === "github" ? GITHUB : GITLAB)(runner(env, forge, name, ctx), name);
			};
			const refOf = (url: string) => {
				const ref = parseLink(url);
				if (ref === undefined) throw new Error("This isn't a link to a pull request, merge request, or issue.");
				return ref;
			};
			return {
				repositories: ({ machine, folder }, ctx) =>
					told(async () => {
						const here = await device(ctx);
						return here.machine === machine ? repositoriesIn(here.env, folder, ctx) : [];
					}, ctx),
				read: ({ url }, ctx) =>
					told(async (): Promise<Item> => {
						const ref = refOf(url);
						const item = await (await reads(ref.host, ctx)).item(ref);
						if (item === undefined) throw new Error("There is nothing with this number, or you may not see it.");
						return item;
					}, ctx),
				files: ({ url }, ctx) =>
					told(async (): Promise<Files> => {
						const ref = refOf(url);
						const from = await reads(ref.host, ctx);
						const files = [];
						for (let page = 1; page <= PAGES; page++) {
							const some = await from.files(ref, page);
							files.push(...some);
							if (some.length < 100) return { files, more: false };
						}
						return { files, more: true };
					}, ctx),
				log: ({ url }, ctx) =>
					told(async () => {
						const job = jobOf(url);
						if (job === undefined) throw new Error("This check has no log that can be read here.");
						const text = await (await reads(job.host, ctx)).log(job.project, job.job, LOG);
						return { text, cut: text.length === LOG };
					}, ctx),
			};
		},
		{ admit: admitOwner },
	);
});
