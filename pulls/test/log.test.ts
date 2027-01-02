// A job's log as people read it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { jobOf, readable } from "../log.ts";
import { recorded } from "./recorded.ts";

test("GitHub's: no times or colour codes, and its errors are marked", () => {
	const lines = readable(recorded.githubLog());
	assert.equal(lines[0]!.text, "Current runner version: '2.338.2'");
	const errors = lines.filter((line) => line.mark === "error");
	assert.deepEqual(
		errors.map((line) => line.text),
		["Process completed with exit code 1."],
	);
	assert.equal(lines.filter((line) => line.mark === "warning").length, 4);
	assert.ok(lines.some((line) => line.mark === "group" && line.text === "Runner Image Provisioner"));
	// biome-ignore lint/suspicious/noControlCharactersInRegex: that none is left
	assert.ok(!lines.some((line) => /\x1b|##\[/.test(line.text)));
});

test("GitLab's: sections, times, and a progress line's last words", () => {
	const log = [
		"\u001b[0KRunning with gitlab-runner\u001b[0;m",
		"section_start:1560896352:my_section[collapsed=true]\r\u001b[0KFetching changes",
		"section_end:1560896353:my_section\r\u001b[0K",
		// As gitlab.com writes them: a heading on a line of its own, after the last section's end.
		"2026-12-21T00:36:52.866586Z 00O section_end:1797813412:prepare_executor\r\u001b[0K",
		"2026-12-21T00:36:52.866685Z 00O+section_start:1797813412:prepare_script\r\u001b[0K",
		"2026-12-21T00:36:52.867421Z 00O+\u001b[0K\u001b[36;1mPreparing environment\u001b[0;m\u001b[0;m",
		"2024-05-22T12:43:46.962646Z 00O compiling",
		"10%\r50%\r100%",
		"\u001b[31;1mERROR: Job failed: exit code 1\u001b[0;m",
	].join("\n");
	assert.deepEqual(readable(log), [
		{ text: "Running with gitlab-runner" },
		{ text: "Fetching changes", mark: "group" },
		{ text: "Preparing environment", mark: "group" },
		{ text: "compiling" },
		{ text: "100%" },
		{ text: "ERROR: Job failed: exit code 1", mark: "error" },
	]);
});

test("whose log a check's link names", () => {
	assert.deepEqual(jobOf("https://github.com/o/r/actions/runs/1/job/22"), {
		host: "github.com",
		project: "o/r",
		job: 22,
	});
	assert.deepEqual(jobOf("https://gitlab.com/g/s/p/-/jobs/7"), { host: "gitlab.com", project: "g/s/p", job: 7 });
	assert.equal(jobOf("https://ci.example.com/o/r/7"), undefined);
});
