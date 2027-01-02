// What is asked of GitLab about one merge request or issue. Its jobs are asked for apart: together they come near the
// most GitLab allows in one query.

import type { MrRef } from "../shared/forge/refs.ts";

const DISCUSSIONS = `discussions(last: 100) { pageInfo { hasPreviousPage } nodes { id resolvable resolved
 notes(first: 50) { nodes { body system createdAt url author { username }
  position { filePath newLine oldLine } } } } }`;
const ABOUT = `title description state createdAt webUrl author { username } labels(first: 20) { nodes { title } }
 userPermissions { createNote }`;

const JOBS = `jobs(first: 100) { pageInfo { hasNextPage }
 nodes { id name status allowFailure retried webPath stage { name } } }`;

const project = (ref: MrRef, fields: string) =>
	`query { me: currentUser { username } m0: project(fullPath: ${JSON.stringify(ref.project)}) { webUrl ${fields} } }`;

export const mergeQuery = (ref: MrRef) =>
	project(
		ref,
		`item: mergeRequest(iid: "${ref.number}") { ${ABOUT} draft sourceBranch targetBranch conflicts approved
 approvedBy(first: 100) { nodes { username } }
 diffHeadSha detailedMergeStatus squashOnMerge squashReadOnly shouldRemoveSourceBranch forceRemoveSourceBranch
 may: userPermissions { canApprove canMerge }
 reviewers(first: 50) { nodes { mergeRequestInteraction { reviewState } } }
 diffStatsSummary { additions deletions fileCount } ${DISCUSSIONS} }`,
	);

// An issue's notes have no position.
export const issueQuery = (ref: MrRef) =>
	project(
		ref,
		`item: issue(iid: "${ref.number}") { ${ABOUT} ${DISCUSSIONS.replace(/ resolvable resolved/, "").replace(/\s*position \{[^}]*\}/, "")} }`,
	);

export const jobsQuery = (ref: MrRef) =>
	project(
		ref,
		`item: mergeRequest(iid: "${ref.number}") { headPipeline { status path ${JOBS}
 downstream { nodes { status path project { fullPath } sourceJob { name allowFailure retried } ${JOBS} } } } }`,
	);
