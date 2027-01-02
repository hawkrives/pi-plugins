// GitLab, through `glab`. Ported from mosa (rex-orca), src/mrwatch/query.rs.

import {
	type Answer,
	batches,
	graphql,
	type Json,
	list,
	printable,
	type Run,
	rest,
	textOf,
	timeOf,
} from "../shared/forge/forge.ts";
import { type MrRef, mrRef } from "../shared/forge/refs.ts";
import { checkedId, comparedFiles, editedByOther, type Forge, type Found, inBoth, inUrl, reacting } from "./forge.ts";
import { type Job, type MrState, type Pipeline, type PipelineStatus, writerOf } from "./state.ts";

/** GitLab limits how complex one query may be: it allows 4 of these, and refuses 6. */
const BATCH = 3;

const MERGE_REQUEST = `id state conflicts detailedMergeStatus approved
 notes(last: 20, filter: ONLY_COMMENTS) { nodes { id createdAt url body author { username bot }
  lastEditedAt lastEditedBy { username } } }
 resolvableDiscussionsCount resolvedDiscussionsCount
 headPipeline { id status
  jobs(statuses: [FAILED], first: 50) { nodes { name allowFailure retried webPath } }
  downstream { nodes { status sourceJob { allowFailure retried }
   jobs(statuses: [FAILED], first: 50) { nodes { name allowFailure retried webPath } } } } }`;

const jobsOf = (host: string, jobs: Json): Job[] =>
	list(jobs)
		.filter((job) => job.allowFailure !== true && job.retried !== true)
		.map((job) => ({
			name: textOf(job.name),
			// Jobs that start a child pipeline have no page of their own.
			url: typeof job.webPath === "string" ? `https://${host}${job.webPath}` : "",
		}));

const STATUS: Record<string, PipelineStatus> = {
	SUCCESS: "passed",
	FAILED: "failed",
	MANUAL: "manual",
	CANCELED: "canceled",
	SKIPPED: "skipped",
};
const statusOf = (pipeline: Json): PipelineStatus => STATUS[textOf(pipeline.status)] ?? "running";

export function pipelineOf(host: string, pipeline: Json): Pipeline | undefined {
	if (typeof pipeline?.id !== "string") return undefined;
	const children = list(pipeline.downstream).filter(
		(child) => child.sourceJob?.allowFailure !== true && child.sourceJob?.retried !== true,
	);
	const failedJobs = [pipeline, ...children].flatMap((each) => jobsOf(host, each.jobs));
	let status = statusOf(pipeline);
	// A parent that doesn't wait for its children can pass before they end.
	if (status === "passed") {
		const ended = children.map(statusOf);
		status = (["failed", "running", "manual", "canceled"] as const).find((s) => ended.includes(s)) ?? status;
	}
	return { id: pipeline.id, status, failedJobs };
}

export function stateOf(host: string, me: string, project: Json): MrState | undefined {
	const mr = project?.mr;
	if (typeof mr?.state !== "string") return undefined;
	const merge = textOf(mr.detailedMergeStatus);
	const pipeline = pipelineOf(host, mr.headPipeline);
	return {
		...(typeof mr.id === "string" && typeof project.id === "string"
			? { gitlab: { mr: mr.id, project: project.id } }
			: {}),
		lifecycle: mr.state === "merged" ? "merged" : mr.state === "closed" ? "closed" : "open",
		// `conflicts` is false until GitLab has checked.
		...(["UNCHECKED", "CHECKING", "PREPARING"].includes(merge) ? {} : { conflict: mr.conflicts === true }),
		approved: mr.approved === true,
		comments: list(mr.notes).map((note) => {
			const author = textOf(note.author?.username);
			return {
				id: textOf(note.id),
				author,
				writer: writerOf(author, note.author?.bot === true, me, textOf(note.body)),
				at: timeOf(note.createdAt),
				body: textOf(note.body),
				url: textOf(note.url),
				said: textOf(note.body),
				edited: editedByOther(me, note, note.lastEditedBy?.username),
			};
		}),
		...(pipeline === undefined ? {} : { pipeline }),
		openThreads: Math.max(0, (mr.resolvableDiscussionsCount ?? 0) - (mr.resolvedDiscussionsCount ?? 0)),
	};
}

const api = (run: Run, host: string, path: string) => rest(run, "glab", host, path);
const encoded = (project: string | number) => `projects/${encodeURIComponent(project)}`;

/** The MRs from `branch` of `project`, in it and in the project it was forked from. */
async function foundFor(run: Run, host: string, project: string, branch: string): Promise<Found[]> {
	const own = await api(run, host, encoded(project));
	const found: Found[] = [];
	for (const target of [own, own.forked_from_project]) {
		if (target === null || target === undefined) continue;
		const path = textOf(target.path_with_namespace);
		const merges: Json[] = await api(
			run,
			host,
			`${encoded(target.id)}/merge_requests?source_branch=${encodeURIComponent(branch)}&order_by=created_at&per_page=20`,
		);
		for (const mr of merges) {
			if (mr.source_project_id !== own.id) continue;
			const lifecycle = mr.state === "merged" ? "merged" : mr.state === "closed" ? "closed" : "open";
			const endedAt = lifecycle === "open" ? 0 : timeOf(mr.merged_at ?? mr.closed_at ?? mr.updated_at);
			found.push({
				ref: mrRef("gitlab", host, path, mr.iid),
				lifecycle,
				...(endedAt === 0 ? {} : { endedAt }),
				head: textOf(mr.sha),
				intoDefault: textOf(mr.target_branch) === textOf(target.default_branch),
			});
		}
	}
	return found;
}

const projectQuery = (ref: MrRef, i: number, fields: string) =>
	`m${i}: project(fullPath: ${JSON.stringify(ref.project)}) { id mr: mergeRequest(iid: "${ref.number}") { ${fields} } }`;

const emoji = "awardEmoji { nodes { name user { username } } }";
const hasEyes = (me: string, subject: Json) =>
	list(subject?.awardEmoji).some((each) => each.name === "eyes" && each.user?.username === me);

export const gitlab: Forge = {
	kind: "gitlab",
	async eyes(run, ref) {
		const fields = `author { username } ${emoji}`;
		const query = `query { me: currentUser { username } ${projectQuery(ref, 0, fields)} }`;
		const [asked] = await graphql(run, "glab", ref.host, query, 1, (me, project) => {
			const mr = project?.mr;
			return typeof mr?.id === "string"
				? { id: mr.id, mine: mr.author?.username === me, on: hasEyes(me, mr) }
				: undefined;
		});
		if (asked === undefined || "error" in asked) throw new Error(asked?.error ?? "no answer");
		return asked.value;
	},
	async react(run, ref, id, on) {
		const change = on ? "awardEmojiAdd" : "awardEmojiRemove";
		const mutation = `mutation { ${change}(input: {awardableId: "${checkedId(id)}", name: "eyes"}) { errors } }`;
		await reacting(run, "glab", ref.host, mutation, async () => {
			// A note is a comment; anything else here is the MR itself.
			if (!id.includes("Note/")) return (await gitlab.eyes(run, ref)).on === on;
			const look = `query { currentUser { username } note(id: "${checkedId(id)}") { ${emoji} } }`;
			const out = await run(["glab", "api", "graphql", "--hostname", ref.host, "-f", `query=${look}`]);
			const { data, errors } = JSON.parse(out.stdout);
			const me = textOf(data?.currentUser?.username);
			if (data?.note === null) return !on && me !== "" && errors === undefined;
			return hasEyes(me, data?.note) === on;
		});
	},
	async find(run, host, asked) {
		const answers: Answer<Found[]>[] = [];
		for (const { project, branch } of asked) {
			try {
				answers.push({ value: await foundFor(run, host, project, branch) });
			} catch (error) {
				answers.push({ error: printable(error instanceof Error ? error.message : String(error)) });
			}
		}
		return answers;
	},
	async look(run, host, refs) {
		const answers = [];
		for (const some of batches(refs, BATCH)) {
			const parts = some.map((ref, i) => projectQuery(ref, i, MERGE_REQUEST));
			const query = `query { me: currentUser { username } ${parts.join(" ")} }`;
			const read = (me: string, project: Json) => stateOf(host, me, project);
			answers.push(...(await graphql(run, "glab", host, query, some.length, read)));
		}
		return answers;
	},
	async overlap(run, ref) {
		const fields = "targetBranch divergedFromTargetBranch diffRefs { baseSha } diffStats { path }";
		const query = `query { me: currentUser { username } ${projectQuery(ref, 0, fields)} }`;
		const [asked] = await graphql(run, "glab", ref.host, query, 1, (_me, project) => project?.mr ?? undefined);
		if (asked === undefined || "error" in asked) throw new Error(asked?.error ?? "no answer");
		const mr = asked.value;
		if (mr.divergedFromTargetBranch === false) return [];
		if (!Array.isArray(mr.diffStats)) throw new Error("no list of files");
		const ours = new Set<string>(mr.diffStats.map((file: Json) => textOf(file.path)));
		const range = `from=${textOf(mr.diffRefs?.baseSha)}&to=${inUrl(textOf(mr.targetBranch))}`;
		const compared = await api(run, ref.host, `${encoded(ref.project)}/repository/compare?${range}`);
		return inBoth(ours, comparedFiles(compared.diffs, ["new_path", "old_path"]));
	},
};
