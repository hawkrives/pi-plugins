import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { FlakinessReport as Format } from "@flakiness/flakiness-report";
import { ReportUtils } from "@flakiness/sdk";

const ONE = `import { describe, test } from "node:test";
test("passes", () => {});
test("breaks", () => { throw new Error("no"); });
test("hangs", { timeout: 200 }, () => new Promise((done) => setTimeout(done, 2000)));
test("waits", { skip: "why" }, () => {});
describe("group", () => { test("outer", async (t) => { await t.test("inner", () => {}); }); });
`;
const TWO = `import { test } from "node:test";
test("passes", () => {});
`;

test("writes each outcome, by file and suite, as flakiness.io reads it", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "pi-flakiness-")));
	try {
		mkdirSync(join(dir, "a"));
		writeFileSync(join(dir, "a/one.test.mjs"), ONE);
		writeFileSync(join(dir, "a/two.test.mjs"), TWO);
		const git = (...args: string[]) =>
			execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
				cwd: dir,
				encoding: "utf8",
			});
		git("init", "--quiet");
		git("add", ".");
		git("commit", "--quiet", "--message", "Tests");
		// Within a test run, Node would take this one for a part of it.
		const { NODE_TEST_CONTEXT: _, ...env } = process.env;
		const reporter = fileURLToPath(new URL("../flakiness-report.ts", import.meta.url));
		const run = (folder: string) =>
			spawnSync(process.execPath, ["--test", `--test-reporter=${reporter}`, "a/one.test.mjs", "a/two.test.mjs"], {
				cwd: dir,
				encoding: "utf8",
				env: { ...env, FLAKINESS_REPORT: folder },
			});
		assert.equal(run("").stdout, "", "writes nothing unless told where");
		const ran = run(join(dir, "report"));
		assert.match(ran.stdout, /Wrote 8 results/, ran.stderr);

		const report: Format.Report = JSON.parse(readFileSync(join(dir, "report/report.json"), "utf8"));
		assert.equal(ReportUtils.validateReport(report), undefined);
		assert.equal(report.commitId, git("rev-parse", "HEAD").trim());
		const found: string[] = [];
		ReportUtils.visitTests(report, (each, parents) => {
			const path = [...parents.map(({ title }) => title), each.title].join(" / ");
			found.push(`${path}: ${each.attempts[0]!.status ?? "passed"} at ${each.location?.line}`);
		});
		assert.deepEqual(found.sort(), [
			"a/one.test.mjs / breaks: failed at 3",
			"a/one.test.mjs / group / outer > inner: passed at 6",
			"a/one.test.mjs / group / outer: passed at 6",
			"a/one.test.mjs / hangs: timedOut at 4",
			"a/one.test.mjs / passes: passed at 2",
			"a/one.test.mjs / waits: skipped at 5",
			"a/two.test.mjs / passes: passed at 2",
		]);
		const broke = report.suites!.flatMap(({ tests }) => tests ?? []).find(({ title }) => title === "breaks")!;
		assert.equal(broke.attempts[0]!.errors?.[0]?.message, "no");
		assert.match(broke.attempts[0]!.errors?.[0]?.stack ?? "", /one\.test\.mjs:3/);
	} finally {
		rmSync(dir, { recursive: true });
	}
});
