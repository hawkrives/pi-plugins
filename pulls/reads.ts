// What is run to read from each forge.

import { type Answer, graphql, type Json, type Run, rest } from "../shared/forge/forge.ts";
import { isIssue, type MrRef } from "../shared/forge/refs.ts";
import type { ChangedFile, Item } from "./contract.ts";
import * as github from "./github.ts";
import { itemQuery } from "./github-queries.ts";
import * as gitlab from "./gitlab.ts";
import { issueQuery, jobsQuery, mergeQuery } from "./gitlab-queries.ts";

export type Reads = {
	/** `undefined` when the project has no such number. */
	item(ref: MrRef): Promise<Item | undefined>;
	/** A page of 100 changed files, the first one 1. */
	files(ref: MrRef, page: number): Promise<ChangedFile[]>;
	/** The last `keep` characters of a job's log. */
	log(project: string, job: number, keep: number): Promise<string>;
};

/** What `read` makes of the one thing asked about; throws what the forge says of it. */
async function one<T>(answers: Promise<Answer<T>[]>): Promise<T> {
	const [answer] = await answers;
	if (answer === undefined || "error" in answer) throw new Error(answer?.error ?? "no answer");
	return answer.value;
}

/** A project nobody may see is no project. */
const inProject = (_me: string, project: Json) => ({ project });

async function text(run: Run, argv: readonly string[], keep: number): Promise<string> {
	const out = await run(argv, keep);
	if (out.exitCode !== 0) throw new Error(out.stderr.trim() || "its log can't be read");
	return out.stdout;
}

export const GITHUB = (run: Run, host: string): Reads => ({
	item: async (ref) => {
		const { project } = await one(graphql(run, "gh", host, itemQuery(ref), 1, inProject));
		return github.itemOf(ref, project);
	},
	files: async ({ project, number }, page) =>
		github.filesOf(await rest(run, "gh", host, `repos/${project}/pulls/${number}/files?per_page=100&page=${page}`)),
	log: async (project, job, keep) => {
		const ask = (...more: string[]) =>
			text(run, ["gh", "api", ...more, "--hostname", host, `repos/${project}/actions/jobs/${job}/logs`], keep);
		try {
			return await ask();
		} catch (error) {
			// Newer ones don't write a log with colours unless told to; older ones don't know the option.
			const option = "--allow-escape-sequences";
			if (!String(error).includes(option)) throw error;
			return ask(option);
		}
	},
});

export const GITLAB = (run: Run, host: string): Reads => {
	const ask = async (query: string) => (await one(graphql(run, "glab", host, query, 1, inProject))).project;
	return {
		item: async (ref) => {
			if (isIssue(ref)) return gitlab.itemOf(ref, await ask(issueQuery(ref)));
			const [merge, jobs] = await Promise.all([ask(mergeQuery(ref)), ask(jobsQuery(ref))]);
			const item = gitlab.itemOf(ref, merge);
			return item?.pull === undefined ? item : { ...item, pull: { ...item.pull, ...gitlab.checksOf(host, jobs) } };
		},
		files: async ({ project, number }, page) => {
			const path = `projects/${encodeURIComponent(project)}/merge_requests/${number}/diffs`;
			return gitlab.filesOf(await rest(run, "glab", host, `${path}?per_page=100&page=${page}`));
		},
		log: (project, job, keep) =>
			text(
				run,
				["glab", "api", "--hostname", host, `projects/${encodeURIComponent(project)}/jobs/${job}/trace`],
				keep,
			),
	};
};
