// The pull or merge request a task starts from: which branch it is, in which project, and which of the person's clones
// can take it. Asked of the forge with the logins of `gh` and `glab` on this device.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { kindOf, runner } from "../shared/forge/device.ts";
import { type Json, printable, rest, textOf } from "../shared/forge/forge.ts";
import { type MrRef, type Project, parseMrUrl, parseRemote } from "../shared/forge/refs.ts";
import type { AskedFrom, FoundRepo, From, Request } from "./contract.ts";
import { remotesOf, usualRemote } from "./from.ts";
import { refused } from "./run.ts";

/** The clone's remotes with the project each names. */
async function projectsOf(env: ExecutionEnv, source: string, context: Context) {
	return (await remotesOf(env, source, context)).flatMap(({ name, url }) => {
		const project = parseRemote(url);
		return project === undefined ? [] : [{ name, ...project }];
	});
}

const same = (a: Project, b: Project) => a.host === b.host && a.project.toLowerCase() === b.project.toLowerCase();

/** What the forge says of a request: its branch, and the project that branch is in. */
type Found = {
	ref: MrRef;
	title: string;
	author: string;
	me: string;
	state: "open" | "merged" | "closed";
	branch: string;
	head: string;
};

async function ask(env: ExecutionEnv, url: string, context: Context): Promise<Found> {
	const ref = parseMrUrl(url);
	if (ref === undefined) throw refused(`${url} isn't a link to a pull or merge request`);
	const { host, project, number } = ref;
	const kind = await kindOf(env, host, context);
	const run = runner(env, kind, host, context);
	const get = (program: "gh" | "glab", path: string): Promise<Json> => rest(run, program, host, path);
	if (kind === "github") {
		const [pull, viewer] = await Promise.all([get("gh", `repos/${project}/pulls/${number}`), get("gh", "user")]);
		const head = textOf(pull?.head?.repo?.full_name);
		if (head === "") throw refused("The request's fork is gone, so its branch can't be checked out");
		return {
			ref,
			title: printable(textOf(pull.title)),
			author: printable(textOf(pull.user?.login)),
			me: textOf(viewer?.login),
			state: pull.state === "open" ? "open" : pull.merged_at ? "merged" : "closed",
			branch: textOf(pull.head.ref),
			head,
		};
	}
	const [merge, viewer] = await Promise.all([
		get("glab", `projects/${encodeURIComponent(project)}/merge_requests/${number}`),
		get("glab", "user"),
	]);
	let head = project;
	if (merge?.source_project_id !== merge?.target_project_id) {
		const fork = await get("glab", `projects/${Number(merge.source_project_id)}`).catch(() => undefined);
		head = textOf(fork?.path_with_namespace);
		if (head === "") throw refused("The request's fork is gone, so its branch can't be checked out");
	}
	return {
		ref,
		title: printable(textOf(merge.title)),
		author: printable(textOf(merge.author?.username)),
		me: textOf(viewer?.username),
		state: merge.state === "opened" ? "open" : merge.state === "merged" ? "merged" : "closed",
		branch: textOf(merge.source_branch),
		head,
	};
}

/**
 * The request at `url` and the clones of its project among `clones`: those with it as `origin`, or when there are none,
 * those with it as another remote, such as a clone of one's own fork.
 */
export async function lookUp(
	env: ExecutionEnv,
	clones: readonly FoundRepo[],
	roots: readonly string[],
	url: string,
	context: Context,
): Promise<Request> {
	const { ref, head, ...found } = await ask(env, url, context);
	const base = { host: ref.host, project: ref.project };
	const matching = [];
	// A few at a time: a person may keep hundreds of clones.
	for (let at = 0; at < clones.length; at += 16) {
		const some = await Promise.all(
			clones.slice(at, at + 16).map(async ({ path }) => {
				const remotes = await projectsOf(env, path, context).catch(() => []);
				const own = remotes.filter((remote) => same(remote, base));
				if (own.length === 0) return [];
				const theirs = remotes.filter((remote) => same(remote, { host: ref.host, project: head }));
				const remote = (theirs.find(({ name }) => name === "origin") ?? theirs[0])?.name ?? "";
				return [{ source: path, remote, origin: own.some(({ name }) => name === "origin") }];
			}),
		);
		matching.push(...some.flat());
	}
	const origins = matching.filter(({ origin }) => origin);
	const best = origins.length > 0 ? origins : matching;
	if (best.length === 0) {
		throw refused(`No repository under ${roots.join(", ")} has ${ref.host}/${ref.project} as a remote`);
	}
	const label = `${ref.project}${ref.forge === "gitlab" ? "!" : "#"}${ref.number}`;
	return { ...found, url: ref.url, label, head, clones: best.map(({ source, remote }) => ({ source, remote })) };
}

/** Why the clone at `source` can't take `request`'s branch: it is on a fork that the clone lacks. */
export function lacksFork({ url, head }: Pick<Request, "url" | "head">, source: string): string {
	const host = new URL(url).host;
	return (
		`The branch is on the fork ${host}/${head}, which ${source} has no remote for: add one there with ` +
		"`git remote add <name> <the fork's URL>`, then try again"
	);
}

/** What an agent asks to start from, each found: its clone, branch and remote; and the clones the task then has. */
export async function resolveFrom(
	env: ExecutionEnv,
	clones: readonly FoundRepo[],
	roots: readonly string[],
	sources: readonly string[],
	asked: readonly AskedFrom[],
	context: Context,
): Promise<{ sources: string[]; from: From[] }> {
	const from: From[] = [];
	for (const { url, source, branch, carryOn } of asked) {
		if (url === undefined) {
			if (source === undefined || branch === undefined) {
				throw refused("Each of `from` needs a `url`, or a `source` and a `branch`");
			}
			if (!clones.some(({ path }) => path === source)) throw refused(`${source} is no repository tasks can use`);
			from.push({ source, branch, remote: await usualRemote(env, source, context), carryOn });
			continue;
		}
		const request = await lookUp(env, clones, roots, url, context);
		const named = source ?? sources.find((each) => request.clones.some((clone) => clone.source === each));
		const fit = named === undefined ? request.clones : request.clones.filter((clone) => clone.source === named);
		const [clone, ...others] = fit;
		if (clone === undefined) throw refused(`${named} isn't a clone of ${request.label}'s project`);
		if (others.length > 0) {
			const all = fit.map((each) => each.source).join(", ");
			throw refused(`Several repositories have ${request.label}'s project: give one of them as \`source\`: ${all}`);
		}
		if (clone.remote === "") throw refused(lacksFork(request, clone.source));
		const { title, author } = request;
		const { remote } = clone;
		from.push({ source: clone.source, branch: request.branch, remote, carryOn, url: request.url, title, author });
	}
	return { sources: [...new Set([...sources, ...from.map((each) => each.source)])], from };
}
