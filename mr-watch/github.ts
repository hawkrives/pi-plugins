// GitHub, through `gh`. Ported from mosa (rex-orca), src/mrwatch/query.rs.

import {
	batches,
	checkedId,
	comparedFiles,
	editedByOther,
	type Forge,
	type Found,
	graphql,
	inBoth,
	inUrl,
	type Json,
	list,
	reacting,
	rest,
	textOf,
	timeOf,
} from "./forge.ts";
import { isIssue, type MrRef, mrRef, parseMrUrl } from "./refs.ts";
import { type CloseReason, type Comment, type MrState, type Pipeline, type PipelineStatus, writerOf } from "./state.ts";

const BATCH = 20;

const PULL_REQUEST = `state mergeable reviewDecision headRefOid
 reviewThreads(last: 100) { nodes { isResolved } }
 comments(last: 20) { nodes { id createdAt url body author { login __typename } lastEditedAt editor { login } } }
 reviews(last: 20) { nodes { id state createdAt submittedAt url body author { login __typename }
  lastEditedAt editor { login }
  comments(first: 30) { totalCount nodes { path body replyTo { id } } } } }
 commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) {
  pageInfo { hasNextPage } nodes {
  __typename ... on CheckRun { name conclusion detailsUrl
   checkSuite { workflowRun { databaseId event workflow { databaseId } } } }
  ... on StatusContext { context state targetUrl } } } } } } }`;

const ISSUE = `state stateReason
 comments(last: 20) { nodes { id createdAt url body author { login __typename } } }
 closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { url state } }
 timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) { nodes { ... on ClosedEvent {
  closer { __typename ... on PullRequest { url } } } } }`;

const REASONS: Record<string, CloseReason> = {
	COMPLETED: "completed",
	NOT_PLANNED: "not_planned",
	DUPLICATE: "duplicate",
};

/** The PR link in `value`, in the one form a link has. */
const prUrl = (value: Json) => parseMrUrl(textOf(value?.url))?.url;

export function issueStateOf(me: string, repo: Json): MrState | undefined {
	const issue = repo?.issue;
	if (typeof issue?.state !== "string") return undefined;
	const closed = issue.state === "CLOSED";
	const by = closed ? prUrl(issue.timelineItems?.nodes?.[0]?.closer) : undefined;
	return {
		lifecycle: closed ? "closed" : "open",
		approved: false,
		openThreads: 0,
		comments: list(issue.comments).map((c) => commentOf(me, c, "createdAt", textOf(c.body))),
		issue: {
			...(closed ? { how: REASONS[textOf(issue.stateReason)] ?? "unstated" } : {}),
			...(by === undefined ? {} : { by }),
			linked: list(issue.closedByPullRequestsReferences).flatMap((pr) => {
				const url = prUrl(pr);
				return url === undefined ? [] : [{ url, open: pr.state === "OPEN", merged: pr.state === "MERGED" }];
			}),
		},
	};
}

/** A project from a remote or a link, which `PLAIN` let through: nothing in it can end a quoted string. */
function repository(project: string): string {
	const [owner, name] = project.split("/");
	return `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name ?? "")})`;
}

function commentOf(me: string, value: Json, at: string, body: string): Comment {
	// GitHub gives no author once the account is deleted.
	const author = textOf(value.author?.login) || "ghost";
	return {
		id: textOf(value.id),
		author,
		writer: writerOf(author, value.author?.__typename === "Bot", me, body),
		at: timeOf(value[at]),
		body,
		url: textOf(value.url),
		said: body,
		edited: editedByOther(me, value, value.editor?.login),
	};
}

/** What CodeRabbit hides in a review that has findings, even one that puts them all in its text. */
const CODERABBIT_FINDINGS = "actionable-findings-layout";

/**
 * How many inline comments a bot's review has, if it found something. A bot's reply in a thread is a review too, and
 * doesn't count: agents reply to bots, so waking one for the answer could go on for ever. Nor does a review that only
 * has text, which often says that nothing was found.
 */
function botFindings(review: Json): number | undefined {
	const replies = list(review.comments).filter((c) => c.replyTo !== null && c.replyTo !== undefined).length;
	const comments = Math.max(0, (review.comments?.totalCount ?? 0) - replies);
	const marked = textOf(review.body).includes(CODERABBIT_FINDINGS);
	return comments > 0 || marked || review.state === "CHANGES_REQUESTED" ? comments : undefined;
}

/** A review as a comment, unless it says nothing: a bare approval is not a comment. */
function reviewOf(me: string, review: Json): Comment[] {
	const summary = textOf(review.body);
	const total: number = review.comments?.totalCount ?? 0;
	if (review.state === "PENDING" || (summary === "" && total === 0 && review.state !== "CHANGES_REQUESTED")) {
		return [];
	}
	// An agent's inline comments carry its attribution when the review has no text of its own.
	const first = summary || textOf(list(review.comments)[0]?.body);
	const inline = list(review.comments).map((c) => `${textOf(c.path)}:\n${textOf(c.body)}`);
	const more = total - inline.length;
	const rest = more > 0 ? [`(${more} more inline comment${more === 1 ? "" : "s"})`] : [];
	const comment = {
		...commentOf(me, review, "submittedAt", first),
		// Its comments on lines aren't commands.
		said: summary,
		body: [...(summary === "" ? [] : [summary]), ...inline, ...rest].join("\n\n"),
	};
	const findings = comment.writer === "bot" ? botFindings(review) : undefined;
	return [findings === undefined ? comment : { ...comment, findings }];
}

/** How a check run or a commit status is doing; empty for a check run that hasn't ended. */
const checkOutcome = (check: Json) => textOf(check.__typename === "CheckRun" ? check.conclusion : check.state);

const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "CANCELLED", "ACTION_REQUIRED"]);
const checkFailed = (check: Json) => FAILED.has(checkOutcome(check));

/**
 * Whether a newer run of the workflow that made `check`, started by the same kind of event, replaced it. GitHub itself
 * leaves out what a rerun replaced, so two checks in one run are different jobs, even under one name.
 */
function replaced(check: Json, all: readonly Json[]): boolean {
	const own = check.checkSuite?.workflowRun;
	if (typeof own?.databaseId !== "number") return false;
	return all.some((other) => {
		const newer = other.checkSuite?.workflowRun;
		return (
			typeof newer?.databaseId === "number" &&
			newer.databaseId > own.databaseId &&
			newer.workflow?.databaseId === own.workflow?.databaseId &&
			newer.event === own.event &&
			// A run makes some checks only once others have ended, so a canceled one may not have its successor yet.
			(other.name === check.name || checkOutcome(check) === "CANCELLED")
		);
	});
}

export function pipelineOf(pr: Json): Pipeline | undefined {
	const rollup = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup;
	const state = textOf(rollup?.state);
	if (state === "") return undefined;
	let status: PipelineStatus =
		state === "SUCCESS" ? "passed" : state === "FAILURE" || state === "ERROR" ? "failed" : "running";
	const all = list(rollup.contexts);
	const old = all.filter((check) => replaced(check, all));
	const current = all.filter((check) => !old.includes(check));
	const failedJobs = current.filter(checkFailed).map((check) => {
		const run = check.__typename === "CheckRun";
		return { name: textOf(run ? check.name : check.context), url: textOf(run ? check.detailsUrl : check.targetUrl) };
	});
	// GitHub counts replaced checks as failures too. Its word stands if the failure may be among the checks that
	// weren't fetched.
	if (
		status === "failed" &&
		failedJobs.length === 0 &&
		old.some(checkFailed) &&
		rollup.contexts?.pageInfo?.hasNextPage === false
	) {
		const well = current.every((check) => ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(checkOutcome(check)));
		status = well ? "passed" : "running";
	}
	return { id: textOf(pr.headRefOid), status, failedJobs };
}

export function stateOf(me: string, repo: Json): MrState | undefined {
	const pr = repo?.pr;
	if (typeof pr?.state !== "string") return undefined;
	const comments = [
		...list(pr.comments).map((c) => commentOf(me, c, "createdAt", textOf(c.body))),
		...list(pr.reviews).flatMap((r) => reviewOf(me, r)),
	].sort((a, b) => a.at - b.at);
	const pipeline = pipelineOf(pr);
	return {
		lifecycle: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : "open",
		...(pr.mergeable === "CONFLICTING"
			? { conflict: true }
			: pr.mergeable === "MERGEABLE"
				? { conflict: false }
				: {}),
		approved: pr.reviewDecision === "APPROVED",
		comments,
		...(pipeline === undefined ? {} : { pipeline }),
		openThreads: list(pr.reviewThreads).filter((thread) => thread.isResolved === false).length,
	};
}

const NODES = "number state mergedAt closedAt baseRefName headRefOid headRepository { nameWithOwner }";

/** The PRs from `branch` in the repository and its parent, leaving out those from forks of the same branch's name. */
function foundIn(host: string, repo: Json): Found[] | undefined {
	if (typeof repo?.nameWithOwner !== "string") return undefined;
	const own = repo.nameWithOwner.toLowerCase();
	return [repo, repo.parent].flatMap((target) => {
		if (target === null || target === undefined) return [];
		return list(target.pullRequests)
			.filter((pr) => textOf(pr.headRepository?.nameWithOwner).toLowerCase() === own)
			.map((pr): Found => {
				const endedAt = timeOf(pr.mergedAt ?? pr.closedAt);
				return {
					ref: mrRef("github", host, textOf(target.nameWithOwner), pr.number),
					lifecycle: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : "open",
					...(endedAt === 0 ? {} : { endedAt }),
					head: textOf(pr.headRefOid),
					intoDefault: textOf(pr.baseRefName) === textOf(target.defaultBranchRef?.name),
				};
			});
	});
}

const reactions = "reactionGroups { content viewerHasReacted }";
const hasEyes = (subject: Json) =>
	Array.isArray(subject?.reactionGroups) &&
	subject.reactionGroups.some((group: Json) => group.content === "EYES" && group.viewerHasReacted === true);

export const github: Forge = {
	kind: "github",
	async eyes(run, ref) {
		const query = `query { me: viewer { login } m0: ${repository(ref.project)} {
 pr: pullRequest(number: ${ref.number}) { id author { login } ${reactions} } } }`;
		const [asked] = await graphql(run, "gh", ref.host, query, 1, (me, repo) => {
			const pr = repo?.pr;
			return typeof pr?.id === "string" ? { id: pr.id, mine: pr.author?.login === me, on: hasEyes(pr) } : undefined;
		});
		if (asked === undefined || "error" in asked) throw new Error(asked?.error ?? "no answer");
		return asked.value;
	},
	async react(run, ref, id, on) {
		const change = on ? "addReaction" : "removeReaction";
		const mutation = `mutation { ${change}(input: {subjectId: "${checkedId(id)}", content: EYES}) { reaction { content } } }`;
		await reacting(run, "gh", ref.host, mutation, async () => {
			const look = `query { node(id: "${checkedId(id)}") { ... on Reactable { ${reactions} } } }`;
			const out = await run(["gh", "api", "graphql", "--hostname", ref.host, "-f", `query=${look}`]);
			const answer = JSON.parse(out.stdout);
			// A comment that is gone has none.
			if (answer.data?.node === null) return !on && answer.errors?.[0]?.type === "NOT_FOUND";
			return hasEyes(answer.data?.node) === on;
		});
	},
	async find(run, host, asked) {
		const answers = [];
		for (const some of batches(asked, BATCH)) {
			const parts = some.map(({ project, branch }, i) => {
				const from = `nameWithOwner defaultBranchRef { name } pullRequests(headRefName: ${JSON.stringify(branch)},
 first: 10, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${NODES} } }`;
				return `m${i}: ${repository(project)} { ${from} parent { ${from} } }`;
			});
			const query = `query { me: viewer { login } ${parts.join(" ")} }`;
			answers.push(...(await graphql(run, "gh", host, query, some.length, (_me, repo) => foundIn(host, repo))));
		}
		return answers;
	},
	async look(run, host, refs) {
		const answers = [];
		for (const some of batches(refs, BATCH)) {
			const parts = some.map((ref, i) => {
				const what = isIssue(ref)
					? `issue(number: ${ref.number}) { ${ISSUE} }`
					: `pr: pullRequest(number: ${ref.number}) { ${PULL_REQUEST} }`;
				return `m${i}: ${repository(ref.project)} { ${what} }`;
			});
			const query = `query { me: viewer { login } ${parts.join(" ")} }`;
			const read = (me: string, repo: Json) => (repo?.issue ? issueStateOf(me, repo) : stateOf(me, repo));
			answers.push(...(await graphql(run, "gh", host, query, some.length, read)));
		}
		return answers;
	},
	async overlap(run, ref: MrRef) {
		// `baseRefOid` can be older than the branch's newest commit.
		const query = `query { me: viewer { login } m0: ${repository(ref.project)} {
 pr: pullRequest(number: ${ref.number}) { baseRefName headRefOid } } }`;
		const [asked] = await graphql(run, "gh", ref.host, query, 1, (_me, repo) => repo?.pr ?? undefined);
		if (asked === undefined || "error" in asked) throw new Error(asked?.error ?? "no answer");
		const head = textOf(asked.value.headRefOid);
		const target = inUrl(textOf(asked.value.baseRefName));
		// GitHub lists 300 files at most.
		const files = async (range: string) =>
			comparedFiles((await rest(run, "gh", ref.host, `repos/${ref.project}/compare/${range}`)).files, [
				"filename",
				"previous_filename",
			]);
		const theirs = await files(`${head}...${target}`);
		return theirs.size === 0 ? [] : inBoth(await files(`${target}...${head}`), theirs);
	},
};
