// What to open: read from what a person typed or an agent gave, and written in a tab's address.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { type MrRef, mrRef, parseGitLabIssueUrl, parseIssueUrl, parseMrUrl } from "../shared/forge/refs.ts";

/** The pull request, merge request, or issue a link names. */
export const parseLink = (url: string): MrRef | undefined =>
	parseMrUrl(url) ?? parseIssueUrl(url) ?? parseGitLabIssueUrl(url);

/** A bare number means one of a repository that the session works in. `issue`: GitLab numbers those apart. */
export type Typed = { ref: MrRef } | { number: number; issue: boolean };

const SCHEME = /^https?:\/\//;

export function parseTyped(text: string): Typed | undefined {
	const typed = text.trim();
	const bare = /^([#!]?)(\d{1,9})$/.exec(typed);
	if (bare !== null) return { number: Number(bare[2]), issue: bare[1] === "#" };
	const short = /^([\w.-]+(?:\/[\w.-]+)+)([#!])(\d{1,9})$/.exec(typed);
	const ref =
		short === null
			? parseLink(SCHEME.test(typed) ? typed : `https://${typed}`)
			: named(short[1]!, short[2] === "#", Number(short[3]));
	return ref === undefined ? undefined : { ref };
}

/** `owner/repo#12` is GitHub's way, `group/project!12` GitLab's, and a `#` after a longer path a GitLab issue. */
function named(project: string, hash: boolean, number: number): MrRef | undefined {
	if (!hash) return parseLink(mrRef("gitlab", "gitlab.com", project, number).url);
	if (project.split("/").length === 2) return parseLink(mrRef("github", "github.com", project, number).url);
	return parseLink(`https://gitlab.com/${project}/-/issues/${number}`);
}

/** One of a repository's by its number. */
export function numbered(
	{ forge, host, project }: Pick<MrRef, "forge" | "host" | "project">,
	{ number, issue }: { number: number; issue: boolean },
): MrRef {
	const ref = mrRef(forge, host, project, number);
	return forge === "gitlab" && issue ? { ...ref, url: `https://${host}/${project}/-/issues/${number}` } : ref;
}

/** `owner/repo#12`, or `group/project!12` for a GitLab merge request. */
export const labelOf = ({ project, number, url }: MrRef) =>
	`${project}${url.includes("/-/merge_requests/") ? "!" : "#"}${number}`;

/** What a tab shows: its link without `https://`; none: the field to open one. */
export type Shown = string | undefined;

export const shownOf = (ref: MrRef): string => ref.url.replace(SCHEME, "");
export const refOf = (shown: string): MrRef | undefined => parseLink(`https://${shown}`);

export const routeOf: RouteShape<Shown> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		const shown = segments.join("/");
		return refOf(shown) === undefined ? undefined : { value: shown, inner: [] };
	},
	format: (shown) => (shown === undefined ? [] : shown.split("/")),
};
