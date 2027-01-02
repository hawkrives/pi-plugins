// Which rule a tool call falls under.

import assert from "node:assert/strict";
import { test } from "node:test";
import { START_TOOL } from "../../autoresearch/contract.ts";
import { actionFor, callText, type Rule } from "../rules.ts";

const rule = (action: Rule["action"], tool = "", pattern = ""): Rule => ({ id: action + tool, tool, pattern, action });
const bash = (command: string) => ({ name: "bash", arguments: { command } });

test("a rule for shell commands is about every tool that runs or feeds a shell, and no other", () => {
	const rules = [rule("ask")];
	assert.equal(actionFor(rules, bash("ls")), "ask");
	assert.equal(actionFor(rules, { name: "pi__terminals__tools__open", arguments: { command: "ls" } }), "ask");
	assert.equal(actionFor(rules, { name: "pi__terminals__tools__send", arguments: { keys: ["l", "s"] } }), "ask");
	assert.equal(actionFor(rules, { name: START_TOOL, arguments: { goal: "x", script: "ls" } }), "ask");
	assert.equal(actionFor(rules, { name: "read", arguments: { path: "ls" } }), undefined);
});

test("a pattern is looked for in the command, and keys typed one by one make one line", () => {
	const rules = [rule("block", "", "git push")];
	assert.equal(actionFor(rules, bash("cd x && git push")), "block");
	assert.equal(actionFor(rules, bash("git status")), undefined);
	const keys = [..."git push"];
	assert.equal(actionFor(rules, { name: "pi__terminals__tools__send", arguments: { keys } }), "block");
});

test("the strictest rule that matches decides, whatever their order", () => {
	const rules = [rule("review"), rule("ask", "", "push"), rule("block", "", "--force")];
	assert.equal(actionFor(rules, bash("ls")), "review");
	assert.equal(actionFor(rules, bash("git push")), "ask");
	assert.equal(actionFor(rules, bash("git push --force")), "block");
	assert.equal(actionFor(rules.toReversed(), bash("git push --force")), "block");
});

test("a star in a tool's name stands for anything", () => {
	const named = (tool: string, name: string) => actionFor([rule("ask", tool)], { name, arguments: {} });
	assert.equal(named("mcp__linear__*", "mcp__linear__save"), "ask");
	assert.equal(named("mcp__linear__*", "mcp__github__save"), undefined);
	assert.equal(named("mcp__*__delete*", "mcp__github__delete_repo"), "ask");
	assert.equal(named("*", "write"), "ask");
	assert.equal(named("write", "write_all"), undefined);
	assert.equal(named("ab*ba", "aba"), undefined);
});

test("a pattern that takes too long counts as a match", () => {
	assert.equal(actionFor([rule("block", "", "^(a+)+$")], bash(`${"a".repeat(40)}!`)), "block");
});

test("what is judged is the command itself, or the whole input of another tool", () => {
	assert.equal(callText(bash("ls -l")), "ls -l");
	assert.equal(callText({ name: "write", arguments: { path: "a" } }), '{\n  "path": "a"\n}');
});
