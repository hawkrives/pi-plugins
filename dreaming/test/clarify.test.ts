// Questions about rough ideas: whom it may ask about, and what becomes of the model's answers.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { AskedIdea } from "../../ideas/contract.server.ts";
import type { Idea } from "../../ideas/contract.ts";
import { clarify, restedIdeas, WAITING } from "../clarify.ts";
import type { Ask } from "../night.ts";

const idea = (name: string, more: Partial<Idea> = {}): Idea => ({
	idea: name,
	title: name,
	sources: [],
	text: `Something like ${name}.`,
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
const asked = (name: string, state: AskedIdea["state"], round = 1): AskedIdea => ({
	idea: name,
	round,
	state,
	questions: [{ question: "What for?", options: [], answer: state === "asked" ? "" : "Speed" }],
});
const model = (rough: object, workIn: object = {}) => {
	const sent: string[] = [];
	const ask: Ask = async (system, input) => {
		sent.push(input);
		const answer = system.includes("find the one") ? rough : workIn;
		return { text: JSON.stringify(answer), usage: { input: 1, output: 1, cost: 0 } };
	};
	return { ask, sent };
};
const input = { ideas: [] as Idea[], asked: [] as AskedIdea[], clear: [], before: 10 };

test("it asks about rested ideas that weren't asked about, and only while few wait", () => {
	const ideas = [idea("Old"), idea("New", { createdAt: 11 }), idea("Started", { state: "started" }), idea("Asked")];
	const names = (more: object) => restedIdeas({ ...input, ideas, ...more }).map((each) => each.idea);
	assert.deepEqual(names({ asked: [asked("Asked", "rough")] }), ["Old"]);
	assert.deepEqual(names({ clear: [{ idea: "Old", revision: 1 }] }), ["Asked"]);
	// Changed since it was clear.
	assert.deepEqual(names({ clear: [{ idea: "Old", revision: 0 }] }), ["Old", "Asked"]);
	assert.deepEqual(names({ asked: Array.from({ length: WAITING }, (_, at) => asked(`W${at}`, "asked")) }), []);
});

test("it asks about one idea a night, with questions that can be shown", async () => {
	const many = Array.from({ length: 5 }, (_, at) => ({ question: `Question ${at}?`, options: ["A", "A", "B"] }));
	const { ask, sent } = model({
		rough: { idea: "I2", questions: [{ question: "Hid\u{202e}den?", options: [] }, ...many] },
		clear: ["I1", "I2", "I9"],
	});
	const found = await clarify({ ...input, ideas: [idea("One"), idea("Two"), idea("Three")] }, ask);
	assert.equal(sent.length, 1);
	assert.deepEqual(
		found.asking.map(({ idea: { title }, questions }) => [title, questions]),
		[["Two", [0, 1, 2].map((at) => ({ question: `Question ${at}?`, options: ["A", "B"] }))]],
	);
	assert.deepEqual(found.clear, ["One"]);
	assert.deepEqual(
		(await clarify({ ...input, ideas: [idea("One")] }, model({ rough: null, clear: [] }).ask)).asking,
		[],
	);
	const quiet = model({});
	await clarify(input, quiet.ask);
	assert.equal(quiet.sent.length, 0);
});

test("answers are worked into the text, or lead to one more round", async () => {
	const ideas = [idea("One")];
	const text = { title: "One", text: "Do One, for speed.", questions: [], why: "For speed." };
	const worked = await clarify({ ...input, ideas, asked: [asked("One", "answered")] }, model({}, text).ask);
	assert.deepEqual(
		worked.suggestions.map(({ kind, keep, text: now }) => [kind, keep, now]),
		[["clarify", "One", "Do One, for speed."]],
	);
	const more = { title: "", text: "", questions: [{ question: "How fast?", options: [] }] };
	const again = await clarify({ ...input, ideas, asked: [asked("One", "answered")] }, model({}, more).ask);
	assert.equal(again.asking[0]!.questions[0]!.question, "How fast?");
	assert.deepEqual(again.suggestions, []);
	// After the second round it asks no more, whatever the model says.
	const last = await clarify({ ...input, ideas, asked: [asked("One", "answered", 2)] }, model({}, more).ask);
	assert.deepEqual([last.asking, last.suggestions, last.dropped.length], [[], [], 1]);
});
