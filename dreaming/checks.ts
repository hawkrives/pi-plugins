// The model's answers in their fixed form, and what of them may be proposed. What the model read may have been written
// to mislead it, so nothing here trusts it.

import { createHash } from "node:crypto";
import type { Change, Page } from "./memento.ts";
import { HIDDEN, hide } from "./secrets.ts";

export const PREFIXES = ["/services/", "/systems/", "/projects/", "/decisions/", "/preferences/"];
const PATH = /^\/(?:[A-Za-z0-9][A-Za-z0-9._-]{0,80}\/){1,3}[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.md$/;
const TYPES = ["concept", "instance", "person", "project", "service", "system"];
export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 300;
export const BODY_MAX = 12_000;
export const FACT_MAX = 600;
const REASON_MAX = 600;
/** A patch keeps at least this share of the page it replaces. */
const KEEPS = 0.6;
/** Control characters, and those that hide or reorder text. */
const UNSEEN =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: finding them is the point.
	/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/;

export type Fact = {
	readonly id: string;
	readonly fact: string;
	/** The session's label. */
	readonly source: string;
	readonly search: readonly string[];
};

export type Candidate = Change & {
	/** Why, in the model's words. */
	readonly reason: string;
	readonly facts: readonly string[];
	/** The pages it compared, for a contradiction. */
	readonly pages: readonly string[];
};

/** `text`'s JSON object; a code fence around it is allowed, nothing else. */
export function parsed(text: string): Record<string, unknown> {
	const bare = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*)\n```$/, "$1");
	let value: unknown;
	try {
		value = JSON.parse(bare);
	} catch {
		throw new Error("The model didn't answer in JSON.");
	}
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error("The model's answer isn't a JSON object.");
	}
	return value as Record<string, unknown>;
}

export const rows = (value: unknown, name: string): Record<string, unknown>[] => {
	if (!Array.isArray(value)) throw new Error(`The model's answer has no list of ${name}.`);
	return value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null);
};
export const word = (value: unknown) => (typeof value === "string" ? value.trim() : "");
export const words = (value: unknown) => (Array.isArray(value) ? value.map(word).filter((each) => each !== "") : []);

/** Whether `text` can be shown and kept as it is: no secret, no unseen character. */
export function clean(text: string): boolean {
	return !UNSEEN.test(text) && !text.includes(HIDDEN) && hide(text) === text;
}

/** The facts of the first answer: those from a session that was read, that are short and clean. */
export function factsOf(answer: string, sources: ReadonlySet<string>, first: number): Fact[] {
	const facts: Fact[] = [];
	for (const row of rows(parsed(answer).facts, "facts")) {
		const fact = word(row.fact);
		const source = word(row.source);
		if (fact === "" || fact.length > FACT_MAX || !clean(fact) || !sources.has(source)) continue;
		const search = words(row.search)
			.slice(0, 3)
			.map((query) => query.slice(0, 80));
		facts.push({
			id: `F${first + facts.length}`,
			fact,
			source,
			search: search.length > 0 ? search : [fact.slice(0, 80)],
		});
	}
	return facts;
}

export function candidatesOf(answer: string): Candidate[] {
	return rows(parsed(answer).changes, "changes").map((row) => {
		const kind = row.kind === "patch" ? "patch" : "create";
		const type = word(row.type);
		return {
			kind,
			path: word(row.path),
			body: word(row.body),
			title: word(row.title),
			concept_type: TYPES.includes(type) ? type : "concept",
			description: word(row.description),
			tags: words(row.tags)
				.filter((tag) => /^[a-z0-9][a-z0-9-]{0,30}$/.test(tag))
				.slice(0, 8),
			reason: word(row.reason),
			facts: words(row.facts),
			pages: words(row.pages),
		};
	});
}

/** A fact as two nights would both write it. */
export const factKey = (fact: string) =>
	createHash("sha256")
		.update(
			fact
				.toLowerCase()
				.replace(/[^\p{L}\p{N}]+/gu, " ")
				.trim(),
		)
		.digest("hex")
		.slice(0, 16);

export const changeKey = (path: string, body: string) =>
	createHash("sha256")
		.update(`${path}\n${body.replace(/\s+/g, " ").trim()}`)
		.digest("hex")
		.slice(0, 16);

export type Known = {
	/** The pages the model was shown, by path. */
	readonly read: ReadonlyMap<string, Page>;
	/** Pages a proposal is waiting for. */
	readonly pending: ReadonlySet<string>;
	/** `changeKey`s of everything proposed before. */
	readonly proposed: ReadonlySet<string>;
	/** `factKey`s of what was rejected. */
	readonly rejected: ReadonlySet<string>;
	readonly facts: ReadonlyMap<string, Fact>;
	/** Whether a page exists at a path the model wasn't shown. */
	exists(path: string): Promise<boolean>;
};

/** Why `change` may not be proposed; `undefined` when it may. */
export async function refusal(change: Candidate, known: Known): Promise<string | undefined> {
	const { kind, path, body, title = "", description = "", reason } = change;
	if (path.length > 200 || !PATH.test(path) || !PREFIXES.some((prefix) => path.startsWith(prefix))) {
		return "its path isn't allowed";
	}
	if (body.length < 20 || body.length > BODY_MAX) return "its body is too short or too long";
	if (title.length > TITLE_MAX || description.length > DESCRIPTION_MAX || reason.length > REASON_MAX) {
		return "its title, description or reason is too long";
	}
	if (![title, description, body, reason, path].every(clean)) return "it holds a secret or hidden characters";
	const facts = change.facts.map((id) => known.facts.get(id)).filter((fact) => fact !== undefined);
	const compared = change.pages.filter((page) => known.read.has(page));
	if (facts.length === 0 && compared.length < 2) return "it names no session that was read, and compares no pages";
	if (facts.length > 0 && facts.every((fact) => known.rejected.has(factKey(fact.fact)))) return "it was rejected";
	if (known.proposed.has(changeKey(path, body))) return "it was proposed before";
	if (known.pending.has(path)) return "a proposal for this page is waiting";
	if (kind === "create") {
		if (title === "" || description === "") return "a new page needs a title and a description";
		return (await known.exists(path)) ? "this page exists already" : undefined;
	}
	const page = known.read.get(path);
	if (page === undefined) return "it changes a page that wasn't read";
	// A patch replaces the body, and the model saw the page with its secrets hidden.
	if (hide(page.body) !== page.body || page.body.length > BODY_MAX) return "this page can't be changed safely";
	if (body === page.body.trim()) return "it changes nothing";
	if (body.length < page.body.trim().length * KEEPS) return "it drops too much of the page";
	return undefined;
}
