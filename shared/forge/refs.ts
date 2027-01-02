// Which forge, host and project a remote or an MR link names. Ported from mosa (rex-orca), src/forge.rs.

export type ForgeKind = "github" | "gitlab";

export type Project = { host: string; project: string };

export type MrRef = Project & { forge: ForgeKind; number: number; url: string };

/** A host or project with nothing a query, a URL or a shell would act on. */
const PLAIN = /^[A-Za-z0-9._/-]+$/;
const plain = (text: string) => PLAIN.test(text) && !text.startsWith("-") && !text.split("/").includes("..");

/** The host and project of a remote's URL: `https://`, `ssh://` or `git@host:path`; `undefined` for anything else. */
export function parseRemote(url: string): Project | undefined {
	const text = url.trim();
	const found =
		/^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(text) ??
		/^(?:[^@/:]+@)?([^/:]+\.[^/:]+):(?!\/)(.+)$/.exec(text);
	if (found === null) return undefined;
	const host = found[1]!.toLowerCase();
	const project = found[2]!.replace(/\/+$/, "").replace(/\.git$/, "");
	return plain(host) && plain(project) && project.includes("/") ? { host, project } : undefined;
}

export function mrRef(forge: ForgeKind, host: string, project: string, number: number): MrRef {
	const part = forge === "gitlab" ? "-/merge_requests" : "pull";
	return { forge, host, project, number, url: `https://${host}/${project}/${part}/${number}` };
}

export const isIssue = (ref: MrRef) => /\/issues\/\d+$/.test(ref.url);

/** The GitHub issue a link names; `undefined` for anything else. */
export function parseIssueUrl(url: string): MrRef | undefined {
	const found = /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/issues\/(\d+)\/?(?:[?#].*)?$/.exec(url.trim());
	if (found === null) return undefined;
	const [, host, project, number] = found as unknown as [string, string, string, string];
	if (!plain(host) || !plain(project)) return undefined;
	const at = host.toLowerCase();
	return {
		forge: "github",
		host: at,
		project,
		number: Number(number),
		url: `https://${at}/${project}/issues/${number}`,
	};
}

/** The GitLab issue a link names, by its older form of two; `undefined` for anything else. */
export function parseGitLabIssueUrl(url: string): MrRef | undefined {
	const found = /^https:\/\/([^/]+)\/(.+?)\/-\/(?:issues|work_items)\/(\d+)\/?(?:[?#].*)?$/.exec(url.trim());
	if (found === null) return undefined;
	const [, name, project, number] = found as unknown as [string, string, string, string];
	const host = name.toLowerCase();
	if (!plain(host) || !plain(project) || !project.includes("/")) return undefined;
	return {
		forge: "gitlab",
		host,
		project,
		number: Number(number),
		url: `https://${host}/${project}/-/issues/${number}`,
	};
}

/** Whether this links a GitLab issue, which can't be watched. */
export const isGitLabIssue = (url: string) => /\/-\/(issues|work_items)\/\d+/.test(url);

/** The MR a link names; `undefined` for anything else. */
export function parseMrUrl(url: string): MrRef | undefined {
	const found = /^https:\/\/([^/]+)\/(.+?)\/(-\/merge_requests|pull)\/(\d+)(?:[/?#].*)?$/.exec(url.trim());
	if (found === null) return undefined;
	const [, host, project, part, number] = found as unknown as [string, string, string, string, string];
	if (!plain(host) || !plain(project)) return undefined;
	const forge = part === "pull" ? "github" : "gitlab";
	if (forge === "github" && project.split("/").length !== 2) return undefined;
	return mrRef(forge, host.toLowerCase(), project, Number(number));
}
