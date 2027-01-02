// What two machines tell each other of an idea, which ideas may leave, and how two changed copies become one. No I/O.

import { arr, bool, int, obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { parseRemote } from "../shared/forge/refs.ts";
import { IdeaId, TEXT_MAX, TITLE_MAX } from "./contract.ts";

/** `main` holds the reference copy and is asked; `other` asks. */
export const Side = oneOf("main", "other");
export type Side = Static<typeof Side>;

const Name = str({ max: 1000 });

/** An idea as both machines write it: a side where each has its own yes or no, and projects where each has its paths. */
export const Shared = obj({
	idea: IdeaId,
	title: str({ min: 1, max: TITLE_MAX }),
	text: str({ min: 1, max: TEXT_MAX }),
	/** `<host>/<owner>/<name>`, in lower case. */
	repos: arr(str({ min: 1, max: 500 }), { max: 20 }),
	session: str({ max: 100 }),
	by: Name,
	recordedOn: Side,
	createdAt: int(),
	state: oneOf("open", "dropped", "done", "merged", "started"),
	endedAt: int(),
	task: str({ max: 100 }),
	taskOn: Side,
	into: str({ max: 100 }),
	rewritten: bool(),
	edited: bool(),
	claim: str({ max: 100 }),
	claimedBy: Name,
	claimOn: Side,
});
export type Shared = Static<typeof Shared>;

/** What a person writes of an idea. */
export const Words = obj({ title: str(), text: str(), repos: arr(str()) });
export type Words = Static<typeof Words>;

export const wordsOf = ({ title, text, repos }: Words): Words => ({ title, text, repos: [...repos] });
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** JSON with each object's keys in order: a copy that was stored or sent may have them in another. */
function canonical(value: unknown): string {
	return JSON.stringify(value, (_key, each: unknown) =>
		typeof each === "object" && each !== null && !Array.isArray(each)
			? Object.fromEntries(Object.entries(each).sort(([a], [b]) => (a < b ? -1 : 1)))
			: each,
	);
}

/** A source that is a project's name: its repository isn't cloned here. */
export const isProject = (source: string) => !source.startsWith("/");

/** The owner a person typed, such as `github.com/ann`, as it is compared; `undefined` when it names none. */
export function ownerOf(typed: string): string | undefined {
	const text = typed
		.trim()
		.replace(/^https?:\/\//i, "")
		.replace(/\/+$/, "")
		.toLowerCase();
	const [host = "", ...path] = text.split("/");
	return path.length > 0 && host.includes(".") && parseRemote(`https://${text}/x`) !== undefined ? text : undefined;
}

/** Whether `project` may be named so in what the other machine sends. */
export function isPlainProject(project: string): boolean {
	const found = parseRemote(`https://${project}`);
	return found !== undefined && `${found.host}/${found.project}`.toLowerCase() === project;
}

/**
 * Whether an idea for `repos` may go to the other machine: each belongs to one of `owners`. One for none goes only when
 * a person said so (`ticked`).
 */
export function mayShare(repos: readonly string[], ticked: boolean, owners: readonly string[]): boolean {
	if (owners.length === 0) return false;
	if (repos.length === 0) return ticked;
	return repos.every((repo) => owners.some((owner) => repo.startsWith(`${owner}/`)));
}

const RANK = { open: 0, dropped: 1, done: 1, merged: 1, started: 2 } as const;

/**
 * This machine's copy and main's as one. `base`: what both last had; none when that isn't known. `settled`: the words of
 * this copy that a person at main has answered already. On a `conflict` a person has to choose between the words: the
 * copy keeps its own until then.
 */
export function merge(
	base: Shared | null,
	own: Shared,
	main: Shared,
	settled: Words | null,
): { readonly idea: Shared; readonly conflict: boolean } {
	const changed = (copy: Shared, ...parts: (keyof Shared)[]) =>
		base === null || parts.some((part) => !same(copy[part], base[part]));
	/** Main's, unless only this copy changed it. */
	const fromMain = (...parts: (keyof Shared)[]) => changed(main, ...parts) || !changed(own, ...parts);
	/** The words that both changed, each in its own way. */
	const clash =
		!same(settled, wordsOf(own)) &&
		(["title", "text", "repos"] as const).some(
			(part) => changed(own, part) && changed(main, part) && !same(own[part], main[part]),
		);
	const answered = same(settled, wordsOf(own));
	const word = (part: "title" | "text" | "repos") => (clash ? own : answered || fromMain(part) ? main : own);

	const bothEnded = changed(own, "state", "task") && changed(main, "state", "task");
	const ending = bothEnded
		? RANK[own.state] > RANK[main.state]
			? own
			: main
		: fromMain("state", "endedAt", "task", "into")
			? main
			: own;
	const claiming = fromMain("claim") ? main : own;
	const claim = ending.state === "open" ? claiming.claim : "";
	return {
		conflict: clash,
		idea: {
			...main,
			title: word("title").title,
			text: word("text").text,
			rewritten: word("text").rewritten,
			repos: [...word("repos").repos],
			edited: own.edited || main.edited,
			state: ending.state,
			endedAt: ending.endedAt,
			task: ending.task,
			taskOn: ending.taskOn,
			into: ending.into,
			claim,
			claimedBy: claim === "" ? "" : claiming.claimedBy,
			claimOn: claim === "" ? "main" : claiming.claimOn,
		},
	};
}
