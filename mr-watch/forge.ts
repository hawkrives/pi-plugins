// What MR watch asks a forge, whichever it is. Ported from mosa (rex-orca), src/forge.rs and src/mrwatch/query.rs.

import { type Answer, type Json, printable, type Run, textOf } from "../shared/forge/forge.ts";
import type { ForgeKind, MrRef } from "../shared/forge/refs.ts";
import type { Lifecycle, MrState } from "./state.ts";

/** A project's branch: whose MRs are wanted. */
export type Branch = { project: string; branch: string };

/** An MR found from a branch of the project's own. */
export type Found = {
	ref: MrRef;
	lifecycle: Lifecycle;
	/** When it merged or closed, in milliseconds since the epoch. */
	endedAt?: number;
	/** The commit at its head. */
	head: string;
	/** Whether it goes into its project's default branch. */
	intoDefault: boolean;
};

/** An MR's own reactions: its id on the forge, whether the person opened it, and whether their 👀 is on it. */
export type Eyes = { id: string; mine: boolean; on: boolean };

export type Forge = {
	/** Whose `ref` is, and whether the person's 👀 is on it. */
	eyes(run: Run, ref: MrRef): Promise<Eyes>;
	/** Puts 👀 on `id`, a comment on `ref` or the MR itself, or takes it off. */
	react(run: Run, ref: MrRef, id: string, on: boolean): Promise<void>;
	kind: ForgeKind;
	/** The MRs from each branch, in the project and in the one it was forked from. */
	find(run: Run, host: string, asked: readonly Branch[]): Promise<Answer<Found[]>[]>;
	/** Each MR's state now. */
	look(run: Run, host: string, refs: readonly MrRef[]): Promise<Answer<MrState>[]>;
	/** The files that `ref` changes, and that its target branch has changed since the MR's branch left it. */
	overlap(run: Run, ref: MrRef): Promise<string[]>;
};

/** Whether someone else may have changed what a comment says. The forge doesn't always say who did. */
export function editedByOther(me: string, value: Json, editor: unknown): boolean {
	if (typeof editor === "string") return editor !== me;
	return typeof value.lastEditedAt === "string" && value.lastEditedAt !== value.createdAt;
}

/** An id that can't change the query it is put in. */
export function checkedId(id: string): string {
	if (!/^[A-Za-z0-9_=:/-]+$/.test(id)) throw new Error(`${JSON.stringify(id)} isn't an ID`);
	return id;
}

/**
 * Sends a reaction, and is content when it turns out to be as wanted anyway: GitLab refuses to do it twice, as after a
 * try whose answer was lost.
 */
export async function reacting(
	run: Run,
	program: "gh" | "glab",
	host: string,
	mutation: string,
	already: () => Promise<boolean>,
): Promise<void> {
	const out = await run([program, "api", "graphql", "--hostname", host, "-f", `query=${mutation}`]);
	let answer: Json;
	try {
		answer = JSON.parse(out.stdout);
	} catch {
		answer = undefined;
	}
	const errors = [
		answer?.errors?.[0]?.message,
		answer?.data?.awardEmojiAdd?.errors?.[0],
		answer?.data?.awardEmojiRemove?.errors?.[0],
	];
	const why = errors.find((each) => typeof each === "string") ?? (out.exitCode === 0 ? undefined : out.stderr);
	if (why === undefined && answer !== undefined) return;
	if (await already().catch(() => false)) return;
	throw new Error(`${program}: ${printable(String(why ?? "the answer isn't JSON"))}`);
}

/** A branch's name as part of a URL. */
export function inUrl(branch: string): string {
	if (!/^[A-Za-z0-9._/+@-]+$/.test(branch) || branch.includes("..")) {
		throw new Error(`the branch ${JSON.stringify(branch)} has characters that can't go in a URL`);
	}
	return branch.replaceAll("+", "%2B");
}

/** The files in both lists. It leaves out Markdown: tests seldom read it, and many MRs change one changelog. */
export const inBoth = (ours: ReadonlySet<string>, theirs: ReadonlySet<string>) =>
	[...ours].filter((path) => theirs.has(path) && !path.endsWith(".md")).sort();

/** The files a comparison of two commits lists, under their old names too. */
export function comparedFiles(files: Json, names: readonly string[]): Set<string> {
	if (!Array.isArray(files)) throw new Error("the comparison has no files");
	return new Set(files.flatMap((file) => names.map((name) => textOf(file[name])).filter((path) => path !== "")));
}
