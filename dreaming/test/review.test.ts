// What a review makes of the model's answers: only what a line on main proves, and never more than it may.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Idea } from "../../ideas/contract.ts";
import type { Ask } from "../night.ts";
import type { Reader, Repo } from "../repos.ts";
import { CHECKS, headsOf, type Looked, review, unread } from "../review.ts";

const LINE = "for (let tries = 0; tries < 3; tries++) {";
const repo: Repo = {
	source: "/a",
	head: "h1",
	commits: [{ commit: "0123456789ab", date: "2027-01-01", at: 100, title: "fetch: retry", files: ["src/fetch.ts"] }],
	files: new Set(["src/fetch.ts", "src/other.ts"]),
};
const reader: Reader = {
	file: async (_source, path) =>
		path === "src/fetch.ts" ? `export function get() {\n\t${LINE}\n}\n` : "nothing here",
};
const idea = (name: string, more: Partial<Idea> = {}): Idea => ({
	idea: name,
	title: name,
	sources: ["/a"],
	text: `Do ${name}, and test it.`,
	session: "",
	by: "Ann",
	createdAt: 1,
	revision: 1,
	state: "open",
	endedAt: 0,
	task: "",
	into: "",
	rewritten: false,
	claim: "",
	claimedBy: "",
	away: false,
	taskAway: false,
	claimAway: false,
	ticked: false,
	...more,
});
/** Answers the shortlist, each check and each comparison in turn; `asked` keeps the inputs. */
function model(first: object, check: object = {}, merge: object = {}) {
	const asked: { step: string; input: string }[] = [];
	const ask: Ask = async (system, input) => {
		const step = system.includes("look at closer")
			? "first"
			: system.includes("compare one idea")
				? "check"
				: "merge";
		asked.push({ step, input });
		const answer = step === "first" ? first : step === "check" ? check : merge;
		return { text: JSON.stringify({ done: [], duplicates: [], ...answer }), usage: { input: 1, output: 1, cost: 0 } };
	};
	return { ask, asked };
}
const input = (ideas: Idea[]) => ({ ideas, repos: [repo], looked: [] });
const named = { done: [{ idea: "I1", files: ["R1:src/fetch.ts"], commits: [] }] };
const part = (more: object = {}) => ({ asks: "Retry", has: true, file: "R1:src/fetch.ts", quote: LINE, ...more });

test("an idea is done only when a line on main proves each part", async () => {
	const answered = async (check: object) => review(input([idea("One")]), reader, model(named, check).ask);
	const done = await answered({ verdict: "done", parts: [part()], why: "It retries." });
	assert.equal(done.dropped.length, 0);
	assert.deepEqual(
		done.suggestions.map(({ kind, ideas, evidence }) => ({ kind, ideas, evidence })),
		[
			{
				kind: "done",
				ideas: [{ idea: "One", revision: 1 }],
				evidence: [{ part: "Retry", source: "/a", path: "src/fetch.ts", quote: LINE }],
			},
		],
	);
	assert.deepEqual(done.looked, ["One"]);
	for (const parts of [
		[],
		// Made up, too short to mean anything, in a file that wasn't shown, or with a part left.
		[part({ quote: "await retry(fetch, { times: 3 });" })],
		[part({ quote: "for (" })],
		[part({ file: "R1:src/other.ts" })],
		[part(), part({ asks: "Test", quote: "it is tested, trust me" })],
		[part(), part({ asks: "Test", has: false, quote: "" })],
	]) {
		const refused = await answered({ verdict: "done", parts, why: "It retries." });
		assert.deepEqual(refused.suggestions, [], JSON.stringify(parts));
		assert.equal(refused.dropped.length, 1);
		assert.equal(refused.verdicts[0]!.verdict, "open");
	}
	assert.deepEqual((await answered({ verdict: "open", parts: [part()], why: "No." })).suggestions, []);
});

test("an idea partly done is trimmed to what is left", async () => {
	const parts = [part(), part({ asks: "Test", has: false, quote: "" })];
	const answered = async (more: object) =>
		review(input([idea("One")]), reader, model(named, { verdict: "partly", parts, why: "No test.", ...more }).ask);
	const [trim] = (await answered({ title: "Test it", text: "Test the retries." })).suggestions;
	assert.deepEqual([trim!.kind, trim!.keep, trim!.title, trim!.text], ["trim", "One", "Test it", "Test the retries."]);
	// A title that is too long doesn't lose the rest.
	assert.equal((await answered({ title: "x".repeat(81), text: "Test it." })).suggestions[0]!.title, "One");
	assert.deepEqual((await answered({ text: "" })).suggestions, []);
	assert.deepEqual((await answered({ text: "Test\u{202e} it." })).suggestions, []);
});

test("a change shows the files it touched as they are now", async () => {
	const { ask, asked } = model(
		{ done: [{ idea: "I1", files: [], commits: ["R1:0123456789ab"] }] },
		{ verdict: "open" },
	);
	await review(input([idea("One")]), reader, ask);
	const shown = JSON.parse(asked[1]!.input);
	assert.deepEqual(
		shown.files.map(({ file }: { file: string }) => file),
		["R1:src/fetch.ts"],
	);
	// Nothing that was named is there: the model isn't asked.
	const gone = model({ done: [{ idea: "I1", files: ["R1:../secret", "R2:x"], commits: ["R1:ffffffffffff"] }] });
	await review(input([idea("One")]), reader, gone.ask);
	assert.equal(gone.asked.length, 1);
});

test("the files an idea names are shown, before those the model picked", async () => {
	const { ask, asked } = model(named, { verdict: "open" });
	await review(input([idea("One", { text: "Fix src/other.ts." })]), reader, ask);
	assert.deepEqual(
		JSON.parse(asked[1]!.input).files.map(({ file }: { file: string }) => file),
		["R1:src/other.ts", "R1:src/fetch.ts"],
	);
});

test("the second look has the files the idea names again, and knows what else it saw and missed", async () => {
	const more = { verdict: "more", files: ["R1:src/third.ts"], parts: [part({ asks: "Test", has: false, quote: "" })] };
	const looks = async (length: number) => {
		const { ask, asked } = model(named, more);
		const three = { ...repo, files: new Set([...repo.files, "src/third.ts"]) };
		const long: Reader = { file: async () => "x".repeat(length) };
		const about = idea("One", { text: "Fix src/other.ts." });
		await review({ ideas: [about], repos: [three], looked: [] }, long, ask);
		const { files, seen, lacking } = JSON.parse(asked[2]!.input);
		return [files.map(({ file }: { file: string }) => file), seen, lacking];
	};
	assert.deepEqual(await looks(100), [["R1:src/other.ts", "R1:src/third.ts"], ["R1:src/fetch.ts"], ["Test"]]);
	// One too long to send twice is said to be seen.
	assert.deepEqual(await looks(18_000), [["R1:src/third.ts"], ["R1:src/other.ts", "R1:src/fetch.ts"], ["Test"]]);
});

test("it can ask for other files once, and is then sent only those and what it proved", async () => {
	type Sent = { files: { file: string }[]; others: string[]; proven: unknown[]; mayAskForMore: boolean };
	const sent: Sent[] = [];
	const answers = [
		named,
		{ verdict: "more", files: ["R1:src/other.ts", "R1:src/gone.ts"], parts: [part()] },
		{ verdict: "partly", parts: [part({ asks: "Test", has: false, quote: "" })], text: "Test it.", why: "No test." },
	];
	const ask: Ask = async (system, value) => {
		if (!system.includes("look at closer")) sent.push(JSON.parse(value));
		return { text: JSON.stringify(answers.shift()), usage: { input: 1, output: 1, cost: 0 } };
	};
	const found = await review(input([idea("One")]), reader, ask);
	assert.deepEqual(
		sent.map(({ files, others, mayAskForMore }) => [files.map(({ file }) => file), others, mayAskForMore]),
		[
			[["R1:src/fetch.ts"], ["R1:src/other.ts"], true],
			[["R1:src/other.ts"], [], false],
		],
	);
	assert.deepEqual(sent[1]!.proven, [{ asks: "Retry", file: "R1:src/fetch.ts", quote: LINE }]);
	// What the first look proved counts, without being sent or said again.
	assert.deepEqual(
		found.suggestions.map(({ kind, text, evidence }) => [kind, text, evidence.map(({ part: each }) => each)]),
		[["trim", "Test it.", ["Retry"]]],
	);
});

test("an idea about files that main no longer has is suggested to be dropped, if they were there", async () => {
	const removed = { commit: "ffffffffffff", date: "2027-01-02", at: 200, title: "Remove old", files: ["old/seed.ts"] };
	const without: Repo = { ...repo, commits: [removed, ...repo.commits] };
	const about = idea("One", { text: "Fix old/seed.ts." });
	const answered = async (more: object, one = about, from = without) => {
		const { ask, asked } = model({}, { verdict: "obsolete", why: "It was removed.", ...more });
		return { asked, found: await review({ ideas: [one], repos: [from], looked: [] }, reader, ask) };
	};
	const { asked, found } = await answered({ gone: ["R1:old/seed.ts"] });
	// Code saw that it is gone: the model is told, though it named nothing to check.
	assert.deepEqual(JSON.parse(asked[1]!.input).gone, [{ file: "R1:old/seed.ts", last: "2027-01-02 Remove old" }]);
	assert.deepEqual(
		found.suggestions.map(({ kind, ideas, evidence }) => ({ kind, ideas, evidence })),
		[
			{
				kind: "obsolete",
				ideas: [{ idea: "One", revision: 1 }],
				evidence: [
					{ part: "No longer on main", source: "/a", path: "old/seed.ts", quote: "2027-01-02 Remove old" },
				],
			},
		],
	);
	assert.equal(found.verdicts[0]!.verdict, "obsolete");
	// Still there, never there, or none named: no suggestion.
	for (const gone of [["R1:src/fetch.ts"], ["R1:old/never.ts"], []]) {
		const refused = (await answered({ gone })).found;
		assert.deepEqual([refused.suggestions, refused.dropped.length], [[], 1], String(gone));
	}
});

test("code's own signs have two of the places, the surest first", async () => {
	const many = Array.from({ length: CHECKS + 2 }, (_, at) => idea(`N${at}`));
	const half = idea("Half", { text: "Fix src/fetch.ts like src/other.ts.", createdAt: 1 });
	const whole = idea("Whole", { text: "Fix src/fetch.ts.", createdAt: 50 });
	const last = idea("Last", { text: "Fix src/fetch.ts.", createdAt: 60 });
	const first = { done: many.map((_, at) => ({ idea: `I${at + 1}`, files: ["R1:src/fetch.ts"], commits: [] })) };
	const { ask } = model(first, { verdict: "open" });
	const { verdicts } = await review(input([...many, half, last, whole]), reader, ask);
	assert.deepEqual(
		verdicts.map(({ title }) => title),
		["N0", "N1", "N2", "Whole", "Last"],
	);
	// With none of its own, the model's picks take every place.
	assert.equal((await review(input(many), reader, model(first, { verdict: "open" }).ask)).verdicts.length, CHECKS);
});

test("an idea checked before is checked again only for a file that changed since", async () => {
	const checks = async (at: number, revision = 1) => {
		const { ask, asked } = model(named, { verdict: "open" });
		const looked = [{ idea: "One", revision, heads: "h0", at }];
		const found = await review({ ideas: [idea("One")], repos: [repo], looked }, reader, ask);
		// Either way it has been looked at.
		assert.deepEqual(found.looked, ["One"]);
		return asked.filter(({ step }) => step === "check").length;
	};
	assert.equal(await checks(99), 1);
	assert.equal(await checks(101), 0);
	// The idea itself changed.
	assert.equal(await checks(101, 0), 1);
});

test("a change is named, not sent whole", async () => {
	const first = { done: [{ idea: "I1", files: ["R1:src/other.ts"], commits: ["R1:0123456789ab"] }] };
	const { ask, asked } = model(first, { verdict: "open" });
	await review(input([idea("One")]), reader, ask);
	const sent = JSON.parse(asked[1]!.input);
	assert.deepEqual(sent.changes, [{ commit: "2027-01-01 fetch: retry", files: ["R1:src/fetch.ts"] }]);
});

test("an idea that names a file changed since is checked, though the model didn't name it", async () => {
	const names = (more: Partial<Idea>) => idea("One", { text: "Fix src/fetch.ts.", ...more });
	const checks = async (one: Idea, looked: Looked[] = []) => {
		const { ask, asked } = model({}, { verdict: "open" });
		await review({ ideas: [one], repos: [repo], looked }, reader, ask);
		return asked.filter(({ step }) => step === "check").length;
	};
	assert.equal(await checks(names({})), 1);
	assert.equal(await checks(names({ text: "Fix it." })), 0);
	// Recorded, or last looked at, after the change.
	assert.equal(await checks(names({ createdAt: 101 })), 0);
	assert.equal(await checks(names({}), [{ idea: "One", revision: 1, heads: "h0", at: 101 }]), 0);
});

test("the same work becomes one idea, and a started one is never rewritten", async () => {
	const pair = { duplicates: [["I1", "I2"]] };
	const same = { verdict: "same", keep: "I2", title: "Both", text: "Do both.", why: "The same." };
	const both = await review(input([idea("One"), idea("Two")]), reader, model(pair, {}, same).ask);
	assert.deepEqual(
		both.suggestions.map(({ kind, keep, text }) => [kind, keep, text]),
		[["merge", "Two", "Do both."]],
	);
	const started = idea("Two", { state: "started", endedAt: 2 });
	const covered = await review(input([idea("One"), started]), reader, model(pair, {}, { ...same, keep: "I1" }).ask);
	assert.deepEqual(
		covered.suggestions.map(({ keep, title, text }) => [keep, title, text]),
		[["Two", "", ""]],
	);
	const apart = await review(input([idea("One"), idea("Two")]), reader, model(pair, {}, { verdict: "apart" }).ask);
	assert.deepEqual(apart.suggestions, []);
	// For other repositories: not even asked.
	const elsewhere = model(pair, {}, same);
	await review(input([idea("One"), idea("Two", { sources: [] })]), reader, elsewhere.ask);
	assert.equal(elsewhere.asked.length, 1);
});

test("an idea is looked at again once it or main changed, and what is past the limit waits", async () => {
	const many = Array.from({ length: CHECKS + 2 }, (_, at) => idea(`N${at}`));
	const first = { done: many.map((_, at) => ({ idea: `I${at + 1}`, files: ["R1:src/fetch.ts"], commits: [] })) };
	const { ask, asked } = model(first, { verdict: "open" });
	const { looked } = await review(input(many), reader, ask);
	assert.equal(asked.filter(({ step }) => step === "check").length, CHECKS);
	assert.deepEqual(
		looked,
		many.slice(0, CHECKS).map((each) => each.idea),
	);

	const one = idea("One");
	const before = [{ idea: "One", revision: 1, heads: headsOf(one, [repo]), at: 5 }];
	assert.deepEqual(unread([one], [repo], before), []);
	assert.equal(unread([{ ...one, revision: 2 }], [repo], before).length, 1);
	assert.equal(unread([one], [{ ...repo, head: "h2" }], before).length, 1);
	const quiet = model({});
	await review({ ideas: [one], repos: [repo], looked: before }, reader, quiet.ask);
	assert.equal(quiet.asked.length, 0);
});
