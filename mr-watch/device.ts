// The forges MR watch asks, and what holds work in a clone.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { jj, kindOf } from "../shared/forge/device.ts";
import type { ForgeKind } from "../shared/forge/refs.ts";
import type { Forge } from "./forge.ts";
import { github } from "./github.ts";
import { gitlab } from "./gitlab.ts";

export const FORGES: Record<ForgeKind, Forge> = { github, gitlab };

/** The forge at `host`; refused when nobody is signed in to it (`kindOf`). */
export const forgeOf = async (env: ExecutionEnv, host: string, context: Context): Promise<Forge> =>
	FORGES[await kindOf(env, host, context)];

/** The revset `base` and the commits of `heads`; one the repository doesn't have adds nothing. */
export const withHeads = (base: string, heads: readonly string[]) =>
	[base, ...heads.map((id) => `present(${id})`)].join(" | ");

/** The commits of `revset` that hold work: not jj's empty, undescribed working copies. */
export async function holdsWork(env: ExecutionEnv, dir: string, head: string, base: string, context: Context) {
	const revset = `(::(${head}) ~ ::(${base})) ~ (empty() & description(exact:""))`;
	const out = await jj(env, dir, ["log", "--no-graph", "-n", "1", "-r", revset, "-T", "commit_id"], context);
	return out.trim() !== "";
}
