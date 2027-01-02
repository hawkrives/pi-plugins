// What is asked of GitHub about one pull request or issue.

import type { MrRef } from "../shared/forge/refs.ts";

/** How many of the newest comments, reviews and threads are read, each. */
const NEWEST = 100;

const SAID = "body createdAt url author { login }";
const COMMENTS = `comments(last: ${NEWEST}) { pageInfo { hasPreviousPage } nodes { id ${SAID} } }`;
const ABOUT = `title body createdAt url author { login } locked labels(first: 20) { nodes { name } } ${COMMENTS}`;

const PULL = `${ABOUT} pullState: state isDraft baseRefName headRefName additions deletions changedFiles mergeable
 mergeStateStatus headRefOid viewerDidAuthor viewerLatestReview { state commit { oid } }
 reviewDecision headRepositoryOwner { login } isCrossRepository
 reviews(last: ${NEWEST}) { pageInfo { hasPreviousPage } nodes { id state submittedAt ${SAID} } }
 reviewThreads(last: ${NEWEST}) { pageInfo { hasPreviousPage } nodes { id isResolved isOutdated path line
  comments(first: 50) { nodes { ${SAID} } } } }
 commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { pageInfo { hasNextPage } nodes {
  __typename ... on CheckRun { databaseId name status conclusion detailsUrl
   checkSuite { workflowRun { databaseId event workflow { databaseId name } } } }
  ... on StatusContext { context state targetUrl } } } } } } }`;

/** GitHub numbers its pull requests and issues together, and its links lead from one to the other. */
export function itemQuery({ project, number }: MrRef): string {
	const [owner, name] = project.split("/");
	return `query { me: viewer { login } m0: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
 url isArchived viewerPermission viewerDefaultMergeMethod mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed
 deleteBranchOnMerge item: issueOrPullRequest(number: ${number}) { __typename
  ... on PullRequest { ${PULL} } ... on Issue { issueState: state ${ABOUT} } } } }`;
}
