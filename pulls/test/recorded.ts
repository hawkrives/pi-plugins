// Real answers of GitHub and GitLab about public projects, recorded with the queries the plugin sends. The people's names
// are changed.

import { readFileSync } from "node:fs";

const read = (name: string) => readFileSync(new URL(`./recorded/${name}`, import.meta.url), "utf8");
// biome-ignore lint/suspicious/noExplicitAny: a forge's answer, as the plugin reads it
const json = (name: string): any => JSON.parse(read(`${name}.json`));

export const recorded = {
	githubPull: () => json("github-pull"),
	githubPullFiles: () => json("github-pull-files"),
	githubIssue: () => json("github-issue"),
	githubLog: () => read("github-job.log"),
	gitlabMerge: () => json("gitlab-merge"),
	gitlabMergeJobs: () => json("gitlab-merge-jobs"),
	gitlabMergeFiles: () => json("gitlab-merge-files"),
	gitlabIssue: () => json("gitlab-issue"),
};
