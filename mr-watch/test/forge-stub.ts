// Stands in for `gh` and `glab` in the tests: answers from the JSON file `FAKE_FORGE` names, and never the network.

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A pull request, or a GitLab merge request: `repo` is its project's path. */
export type FakeMr = {
	repo: string;
	number: number;
	branch: string;
	head: string;
	state?: "OPEN" | "MERGED" | "CLOSED";
	endedAt?: string;
	checks?: "SUCCESS" | "FAILURE" | "PENDING";
	conflict?: boolean;
	/** It is an issue, not a pull request. */
	issue?: boolean;
	comments?: { id: string; author: string; body: string; at: string; editor?: string }[];
};

/** Puts fake `gh` and `glab` first on PATH; `write` sets what they answer. */
export function fakeForge(dir: string) {
	const bin = join(dir, "bin");
	const file = join(dir, "forge.json");
	mkdirSync(bin, { recursive: true });
	const write = (mrs: readonly FakeMr[]) => writeFileSync(file, JSON.stringify(mrs));
	write([]);
	for (const program of ["gh", "glab"]) {
		writeFileSync(
			join(bin, program),
			`#!${process.execPath}\nconst FILE = ${JSON.stringify(file)};\nconst PROGRAM = "${program}";\n${SCRIPT}`,
		);
		chmodSync(join(bin, program), 0o755);
	}
	process.env.PATH = `${bin}:${process.env.PATH}`;
	return { write };
}

/** The programs themselves: CommonJS, as a file without an ending is read. */
const SCRIPT = `
const fs = require("node:fs");
const args = process.argv.slice(2);
const mrs = JSON.parse(fs.readFileSync(FILE, "utf8"));
const say = (value) => process.stdout.write(typeof value === "string" ? value : JSON.stringify(value));
const nodes = (list) => ({ nodes: list });
const stateOf = (mr) => mr.state ?? "OPEN";
const query = (args.at(-1) ?? "").replace(/^query=/, "");
/** The parts of a query, each from its alias to the next one's. */
const parts = () => {
	const found = [...query.matchAll(/(m\\d+): /g)];
	return found.map((each, i) => [each[1], query.slice(each.index, found[i + 1]?.index)]);
};

function github() {
	if (args[0] === "auth") return args.includes("unknown.example") ? process.exit(1) : say("token\\n");
	if (args[1] !== "graphql") return say({ files: [] });
	if (query.startsWith("mutation")) {
		fs.appendFileSync(FILE + ".reactions", query + "\\n");
		return say({ data: {} });
	}
	const data = { me: { login: "me" } };
	for (const [alias, own] of parts()) {
		const [, owner, name] = /repository\\(owner: "([^"]+)", name: "([^"]+)"\\)/.exec(own);
		const repo = owner + "/" + name;
		const branch = /headRefName: "([^"]+)"/.exec(own)?.[1];
		if (branch !== undefined) {
			const list = mrs.filter((mr) => mr.repo === repo && mr.branch === branch).map((mr) => ({
				number: mr.number,
				state: stateOf(mr),
				mergedAt: mr.state === "MERGED" ? mr.endedAt : null,
				closedAt: mr.endedAt ?? null,
				baseRefName: "main",
				headRefOid: mr.head,
				headRepository: { nameWithOwner: repo },
			}));
			data[alias] = { nameWithOwner: repo, defaultBranchRef: { name: "main" }, pullRequests: nodes(list), parent: null };
			continue;
		}
		const mr = mrs.find((each) => each.repo === repo && each.number === Number(/number: (\\d+)/.exec(own)[1]));
		if (mr.issue) {
			data[alias] = { issue: { state: stateOf(mr), stateReason: "COMPLETED", comments: nodes([]) } };
			continue;
		}
		if (own.includes("reactionGroups")) {
			data[alias] = { pr: { id: "PR_" + mr.number, author: { login: "me" }, reactionGroups: [] } };
			continue;
		}
		data[alias] = { pr: {
			state: stateOf(mr),
			mergeable: mr.conflict ? "CONFLICTING" : "MERGEABLE",
			reviewDecision: null,
			headRefOid: mr.head,
			baseRefName: "main",
			reviewThreads: nodes([]),
			comments: nodes((mr.comments ?? []).map((c) => ({
				id: c.id, createdAt: c.at, body: c.body, author: { login: c.author, __typename: "User" },
				url: "https://github.com/" + repo + "/pull/" + mr.number + "#issuecomment-" + c.id,
				editor: c.editor === undefined ? null : { login: c.editor },
			}))),
			reviews: nodes([]),
			commits: nodes([{ commit: { statusCheckRollup: mr.checks === undefined ? null : {
				state: mr.checks,
				contexts: { pageInfo: { hasNextPage: false }, nodes: [{
					__typename: "CheckRun", name: "test", detailsUrl: "",
					conclusion: mr.checks === "PENDING" ? null : mr.checks,
				}] },
			} } }]),
		} };
	}
	say({ data });
}

function gitlab() {
	if (args[0] === "config") return say("token\\n");
	if (args[1] !== "graphql") {
		const path = args.at(-1);
		const listed = /^projects\\/([^/]+)\\/merge_requests\\?source_branch=([^&]+)/.exec(path);
		if (listed === null) {
			if (path.includes("/compare")) return say({ diffs: [] });
			const project = decodeURIComponent(path.slice("projects/".length));
			return say({ id: project, path_with_namespace: project, default_branch: "main", forked_from_project: null });
		}
		const [, project, branch] = listed.map(decodeURIComponent);
		return say(mrs.filter((mr) => mr.repo === project && mr.branch === branch).map((mr) => ({
			iid: mr.number,
			state: stateOf(mr) === "OPEN" ? "opened" : stateOf(mr).toLowerCase(),
			merged_at: mr.state === "MERGED" ? mr.endedAt : null,
			source_project_id: project,
			target_branch: "main",
			sha: mr.head,
		})));
	}
	const data = { me: { username: "me" } };
	for (const [alias, own] of parts()) {
		const [, repo] = /project\\(fullPath: "([^"]+)"\\)/.exec(own);
		const mr = mrs.find((each) => each.repo === repo && each.number === Number(/iid: "(\\d+)"/.exec(own)[1]));
		data[alias] = { mr: {
			state: stateOf(mr) === "OPEN" ? "opened" : stateOf(mr).toLowerCase(),
			conflicts: mr.conflict === true,
			detailedMergeStatus: mr.conflict ? "BROKEN_STATUS" : "MERGEABLE",
			approved: false,
			notes: nodes((mr.comments ?? []).map((c) => ({
				id: c.id, createdAt: c.at, body: c.body, author: { username: c.author, bot: false },
			}))),
			headPipeline: null,
		} };
	}
	say({ data });
}

if (PROGRAM === "gh") github();
else gitlab();
`;
