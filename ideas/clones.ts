// Which project each clone on this device is of, asked of its remotes and kept for a while: two machines name a
// repository by its project, as each has its own path to it.

import { type Ctx, PI_WORKSPACE, type PiRoamPrincipal, withTicks } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ExecutionEnv, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { gitProjectOf, projectOf } from "../shared/forge/device.ts";
import { TasksKind } from "../tasks/contract.ts";
import { isProject } from "./shared.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** How long an answer holds, and how long until a clone that gave none is asked again. */
const HOLDS = 10 * 60_000;
const RETRY = 60_000;
/** How often every clone is asked, when none with its repository's name is the one. */
const ALL = 60 * 60_000;
/** How many clones are asked at once. */
const AT_ONCE = 8;

const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export class Clones {
	readonly #machines: () => MachineKeep;
	readonly #known = new Map<string, { readonly project: string; readonly until: number }>();
	/** When the clones were last looked for, and when every one was last asked. */
	#looked = 0;
	#asked = 0;

	constructor(machines: () => MachineKeep) {
		this.#machines = machines;
	}

	/**
	 * The clones whose project is known, those at `sources` among them. When `repos` has one that isn't, the clones that
	 * tasks can use are looked through first, now and then.
	 */
	async of(
		sources: readonly string[],
		repos: readonly string[],
		ctx: ServerCtx,
	): Promise<{ path: string; project: string }[]> {
		await this.#ask(
			sources.filter((source) => !isProject(source)),
			ctx,
		);
		const lacks = () => {
			const have = new Set([...this.#known.values()].map(({ project }) => project));
			return repos.filter((repo) => !have.has(repo));
		};
		if (lacks().length > 0 && Date.now() - this.#looked > HOLDS) {
			const { thing } = await ctx.get(OneThing, { kind: TasksKind.name });
			if (thing.value !== "") {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing.value as never });
				const paths = (await withTicks(found, "manage")!.repos({}, ctx)).map(({ path }) => path);
				this.#looked = Date.now();
				// Each answer starts a program: a clone is most often in a folder of its repository's name.
				const names = new Set(lacks().map(lastOf));
				await this.#ask(
					paths.filter((path) => names.has(lastOf(path).toLowerCase())),
					ctx,
				);
				if (lacks().length > 0 && Date.now() - this.#asked > ALL) {
					await this.#ask(paths, ctx);
					this.#asked = Date.now();
				}
			}
		}
		return [...this.#known].flatMap(([path, { project }]) => (project === "" ? [] : [{ path, project }]));
	}

	async #ask(paths: readonly string[], ctx: ServerCtx): Promise<void> {
		const now = Date.now();
		const due = [...new Set(paths)].filter((path) => (this.#known.get(path)?.until ?? 0) <= now);
		if (due.length === 0) return;
		const things = await ctx.get(Things, {});
		const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
		const env = (await reachMachine(things, this.#machines(), await things.pi({}, ctx), device, ctx))?.env;
		if (env === undefined) throw new Error("This device can't be reached.");
		const left = [...due];
		await Promise.all(
			Array.from({ length: AT_ONCE }, async () => {
				for (let path = left.pop(); path !== undefined; path = left.pop()) {
					const project = await projectAt(env, path, ctx);
					this.#known.set(path, { project, until: now + (project === "" ? RETRY : HOLDS) });
				}
			}),
		);
	}
}

/** The project of the clone at `path`, in lower case; `""` when it can't be told. */
async function projectAt(env: ExecutionEnv, path: string, ctx: ServerCtx): Promise<string> {
	try {
		const jj = await env.fileInfo(`${path}/.jj`, ctx);
		const found = await (jj.ok ? projectOf : gitProjectOf)(env, path, ctx);
		return found === undefined ? "" : `${found.host}/${found.project}`.toLowerCase();
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return "";
	}
}
