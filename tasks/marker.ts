// The file that marks a task's folder and names the repositories in it, in order. The Changes tab and the agent's prompt
// read it, on whatever machine the folder is. An agent can write to it, so nothing is removed on its word: the server's
// own record decides that.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

export const MARKER = ".pi-task.json";

export type MarkedRepo = {
	readonly name: string;
	readonly source: string;
	readonly bookmark: string;
	/** The branch it started from. */
	readonly from?: { readonly branch: string; readonly remote: string; readonly url?: string };
};
export type Marked = {
	readonly task: string;
	readonly repos: readonly MarkedRepo[];
	/** A worker's coordinator: its session. */
	readonly coordinator?: string;
	/** The task has a user of its own. */
	readonly ownUser?: true;
};

/** A repository's folder name: one step below the task's folder, never a hidden one or a way out. */
export const REPO_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;

export function markerText(marked: Marked): string {
	return `${JSON.stringify(marked, null, "\t")}\n`;
}

/** What `text` says; `undefined` when it is no marker this plugin wrote. */
export function parseMarker(text: string): Marked | undefined {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const { task, repos, coordinator, ownUser } = value as Record<string, unknown>;
	if (typeof task !== "string" || !Array.isArray(repos)) return undefined;
	const read: MarkedRepo[] = [];
	for (const repo of repos as Partial<MarkedRepo>[]) {
		if (typeof repo?.name !== "string" || !REPO_NAME.test(repo.name)) return undefined;
		const { branch, remote, url } = repo.from ?? {};
		read.push({
			name: repo.name,
			source: String(repo.source ?? ""),
			bookmark: String(repo.bookmark ?? ""),
			...(typeof branch === "string" && typeof remote === "string"
				? { from: { branch, remote, ...(typeof url === "string" ? { url } : {}) } }
				: {}),
		});
	}
	return {
		task,
		repos: read,
		...(typeof coordinator === "string" ? { coordinator } : {}),
		...(ownUser === true ? { ownUser } : {}),
	};
}

/** The marker in `folder`; `undefined` when the folder is no task's. */
export async function readMarker(
	env: Pick<ExecutionEnv, "readTextFile">,
	folder: string,
	context: Context,
): Promise<Marked | undefined> {
	const text = await env.readTextFile(`${folder}/${MARKER}`, context);
	return text.ok ? parseMarker(text.value) : undefined;
}
