// What a person may type to open something, and how a tab's address names it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLink, parseTyped, routeOf } from "../target.ts";

const urlOf = (text: string) => {
	const typed = parseTyped(text);
	return typed !== undefined && "ref" in typed ? typed.ref.url : typed;
};

test("links to pull requests, merge requests, and issues on both forges", () => {
	const links = {
		"https://github.com/o/r/pull/12/files#diff-1": "https://github.com/o/r/pull/12",
		"https://github.com/o/r/issues/3#issuecomment-9": "https://github.com/o/r/issues/3",
		"https://gitlab.com/g/s/p/-/merge_requests/4/diffs?x=1": "https://gitlab.com/g/s/p/-/merge_requests/4",
		"https://gitlab.com/g/p/-/issues/5": "https://gitlab.com/g/p/-/issues/5",
		"https://gitlab.com/g/p/-/work_items/5": "https://gitlab.com/g/p/-/issues/5",
		" gitlab.example.com/g/p/-/merge_requests/4 ": "https://gitlab.example.com/g/p/-/merge_requests/4",
	};
	for (const [typed, url] of Object.entries(links)) assert.equal(urlOf(typed), url);
	for (const typed of ["", "hello", "https://github.com/o/r", "https://github.com/o/r/pull/x", "o/../r#1"]) {
		assert.equal(urlOf(typed), undefined, typed);
	}
});

test("short names, and a bare number, which needs a repository", () => {
	assert.equal(urlOf("o/r#12"), "https://github.com/o/r/pull/12");
	assert.equal(urlOf("g/p!12"), "https://gitlab.com/g/p/-/merge_requests/12");
	assert.equal(urlOf("g/s/p#12"), "https://gitlab.com/g/s/p/-/issues/12");
	assert.deepEqual(parseTyped("12"), { number: 12, issue: false });
	assert.deepEqual(parseTyped("!12"), { number: 12, issue: false });
	assert.deepEqual(parseTyped("#12"), { number: 12, issue: true });
});

test("a tab's address holds what it shows, and nothing else can be typed there", () => {
	const url = "https://gitlab.com/g/p/-/merge_requests/4";
	const segments = routeOf.format("gitlab.com/g/p/-/merge_requests/4");
	assert.deepEqual(segments, ["gitlab.com", "g", "p", "-", "merge_requests", "4"]);
	assert.equal(parseLink(`https://${routeOf.parse(segments)?.value}`)?.url, url);
	assert.deepEqual(routeOf.parse([]), { value: undefined, inner: [] });
	assert.equal(routeOf.parse(["gitlab.com", "g"]), undefined);
});
