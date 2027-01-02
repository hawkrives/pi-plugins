// Does each plugin start on data that the plugin's older version wrote? Starts the base commit's plugins on an empty
// test server, lets each plugin's `test/seed.ts` write what it stores, stops, starts the head's plugins on the same
// data, and lets each seed read and write again. It never touches a Pi's own data.
//
//   npm run upgrade-check                            # main against the working copy
//   npm run upgrade-check -- --base <commit> --head <commit>

import { execFileSync, spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const REFUSED = /incompatible request declaration for [\w.-]+/g;
/** Each half is stopped after this long. */
const TIMEOUT_MS = 8 * 60_000;

const { values } = parseArgs({ options: { base: { type: "string" }, head: { type: "string" } } });
const jj = existsSync(join(REPOSITORY, ".jj"));
const run = (program: string, args: string[], cwd = REPOSITORY) =>
	execFileSync(program, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

/** The commit `revision` names. */
const commitOf = (revision: string) =>
	jj
		? run("jj", ["log", "--no-graph", "-r", revision, "-T", "commit_id"])
		: run("git", ["rev-parse", "--verify", `${revision}^{commit}`]);
const base = commitOf(values.base ?? (jj ? "main@origin" : "origin/main"));
const head = values.head === undefined ? undefined : commitOf(values.head);

const work = realpathSync(mkdtempSync(join(tmpdir(), "pi-upgrade-")));
const tree = join(work, "tree");

/** Puts `commit`'s files (none: the working copy's) in `to`. */
function checkOut(commit: string | undefined, to: string): void {
	mkdirSync(to, { recursive: true });
	if (commit === undefined) {
		const skip = new Set([".git", ".jj", "node_modules"]);
		for (const entry of readdirSync(REPOSITORY)) {
			if (!skip.has(entry)) cpSync(join(REPOSITORY, entry), join(to, entry), { recursive: true });
		}
		return;
	}
	const gitDir = jj ? run("jj", ["git", "root"]) : run("git", ["rev-parse", "--absolute-git-dir"]);
	const archive = `${to}.tar`;
	run("git", [`--git-dir=${gitDir}`, "archive", "--output", archive, commit]);
	run("tar", ["-xf", archive, "-C", to]);
	rmSync(archive);
}

/** The dependencies `to` asks for: this checkout's where the lock is the same, else installed for it. */
function install(to: string): void {
	const lock = (dir: string) => readFileSync(join(dir, "package-lock.json"), "utf8");
	const own = join(REPOSITORY, "node_modules");
	if (existsSync(own) && lock(to) === lock(REPOSITORY)) symlinkSync(own, join(to, "node_modules"), "dir");
	else run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], to);
}

const plugins = (dir: string): string[] => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).chord.plugins;

/** What the plugins `names` in `dir` declare as stored: `<plugin's name>.<definition's>`. */
function declared(dir: string, names: readonly string[]): string[] {
	const found: string[] = [];
	for (const plugin of names) {
		const { name } = JSON.parse(readFileSync(join(dir, plugin, "plugin.json"), "utf8"));
		for (const file of readdirSync(join(dir, plugin))) {
			if (!/\.tsx?$/.test(file)) continue;
			const source = readFileSync(join(dir, plugin, file), "utf8");
			const definitions = /\w+Plugin\.(?:thingValue|table|document)\(\s*(?:\w+,\s*)?"([^"]+)"/g;
			for (const [, definition] of source.matchAll(definitions)) {
				if (definition !== undefined) found.push(`${name}.${definition}`);
			}
		}
	}
	return found;
}

/** Those of `names` that nothing in the data folder holds: a document of that kind, or a table of that name. */
function missing(names: readonly string[]): string[] {
	const data = join(work, "data");
	// The server keeps one store, and each session's worker its own.
	const workers = join(data, "workers");
	const stores = [
		join(data, "server"),
		...(existsSync(workers) ? readdirSync(workers).map((worker) => join(workers, worker)) : []),
	];
	const stored = new Set<string>();
	for (const store of stores) {
		const db = new DatabaseSync(join(store, "store.sqlite"), { readOnly: true });
		const documents = db.prepare("SELECT DISTINCT kind FROM chord_documents").all();
		const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
		db.close();
		for (const { kind } of documents) stored.add(String(kind));
		// A table is named `<owner>:<name>`.
		for (const { name } of tables) stored.add(String(name).split(":").at(-1)!);
	}
	return names.filter((name) => !stored.has(name));
}

/** The plugins whose seed wrote in the first half. */
const written = new Set<string>();

/**
 * Runs one half from a copy of `commit`, and answers what its plugins declare as stored. A plugin's seed is the
 * commit's own, so that it matches its code; a plugin without one there gets this checkout's `test` folder. A plugin
 * that stored nothing before is new to the data: in the second half its seed writes instead of checking.
 */
function half(which: "write" | "check", commit: string | undefined): string[] {
	rmSync(tree, { recursive: true, force: true });
	rmSync(join(work, "package"), { recursive: true, force: true });
	checkOut(commit, tree);
	install(tree);
	cpSync(join(REPOSITORY, "scripts/upgrade"), join(tree, "scripts/upgrade"), { recursive: true });
	const names = plugins(tree);
	const seeded = which === "check" ? names : names.filter((name) => declared(tree, [name]).length > 0);
	for (const name of seeded) {
		const test = join(REPOSITORY, name, "test");
		if (!existsSync(join(tree, name, "test/seed.ts")) && existsSync(join(test, "seed.ts"))) {
			cpSync(test, join(tree, name, "test"), { recursive: true });
		}
	}
	// What a Pi loads: the plugins, what they share, and the manifest.
	const installed = join(work, "package");
	for (const name of [...names, "shared", "package.json"]) {
		cpSync(join(tree, name), join(installed, name), { recursive: true });
	}
	const seeds = seeded.flatMap((name) => {
		const file = join(tree, name, "test/seed.ts");
		if (!existsSync(file)) return [];
		const run = written.has(name) ? "check" : "write";
		if (which === "write") written.add(name);
		return [`${run}:${file}`];
	});
	const ran = spawnSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			join(tree, "scripts/upgrade/phase.ts"),
			work,
			...seeds,
		],
		{
			cwd: tree,
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
			timeout: TIMEOUT_MS,
			env: { ...process.env, TMPDIR: join(work, "tmp") },
		},
	);
	process.stdout.write(ran.stdout ?? "");
	process.stderr.write(ran.stderr ?? "");
	// Pi only logs these, and then refuses every request of the type: they aren't among the server's errors. Looked for
	// first, so that a half that also hangs still says it.
	const refused = new Set(`${ran.stdout}${ran.stderr}`.match(REFUSED));
	if (refused.size > 0) throw new Error([...refused].join("; "));
	if (ran.status !== 0) {
		throw new Error(`the ${which} half failed (${ran.signal ?? `exit ${ran.status}`})`);
	}
	return declared(tree, names);
}

const short = (commit: string | undefined) => commit?.slice(0, 12) ?? "the working copy";
let failed = false;
try {
	mkdirSync(join(work, "tmp"));
	mkdirSync(join(work, "scratch"));
	for (const [which, commit] of [
		["write", base],
		["check", head],
	] as const) {
		console.log(`\n== ${which}, with the plugins of ${short(commit)}`);
		const unwritten = missing(half(which, commit));
		if (unwritten.length > 0) {
			throw new Error(
				`no seed wrote ${unwritten.join(", ")}: make the plugin's test/seed.ts write it, or this check can't see a ` +
					"change to it",
			);
		}
	}
	console.log(`\nThe plugins of ${short(head)} start on the data of ${short(base)}.`);
} catch (error) {
	failed = true;
	console.error(`\nUpgrade check failed: ${error instanceof Error ? error.message : error}`);
} finally {
	if (process.env.PI_UPGRADE_KEEP === undefined) rmSync(work, { recursive: true, force: true });
	else console.log(`kept ${work}`);
}
process.exit(failed ? 1 : 0);
