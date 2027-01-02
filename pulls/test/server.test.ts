// The server's answers to the pane: who gets them, what is asked of which forge, and what a failure says.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { PullReader } from "../contract.ts";
import { GITLAB_ISSUE, ISSUE, MERGE, PULL, recordedForge } from "./stub.ts";

let dir: string;
let server: TestServer;
let forge: ReturnType<typeof recordedForge>;

before(async () => {
	dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-pulls-")));
	forge = recordedForge(dir);
	server = await testServer({ plugins: await installed(dir, ["pulls"]) }, context);
});
after(async () => {
	await server.close(context);
	await rm(dir, { recursive: true, force: true });
});

type Reader = Awaited<ReturnType<typeof readerOf>>;
const readerOf = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(PullReader, {});
const ask = async <T>(use: (reader: Reader, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await server.client(await owner(server, context), context)).root(
		async (ctx) => use(await readerOf(ctx), ctx),
		context,
	);

test("only the Pi's owners are let in: it reads with their logins", async () => {
	const ann = await person(server, { name: "Ann" }, context);
	const client = await server.client(ann, context);
	await assert.rejects(client.root(async (ctx) => (await readerOf(ctx)).read({ url: PULL }, ctx), context));
	assert.deepEqual(forge.asked(), []);
});

test("reads each kind on each forge, a merge request with its jobs", async () => {
	const read = (url: string) => ask((reader, ctx) => reader.read({ url }, ctx));
	assert.equal((await read(PULL)).pull?.checks[0]?.state, "failed");
	assert.equal((await read(ISSUE)).kind, "issue");
	assert.equal((await read(GITLAB_ISSUE)).kind, "issue");
	const merge = await read(MERGE);
	assert.deepEqual([merge.pull?.checks.length, merge.pull?.checks[0]?.name], [13, "lint"]);
});

test("lists changed files, and reads the end of a failed job's log", async () => {
	assert.equal((await ask((reader, ctx) => reader.files({ url: PULL }, ctx))).files.length, 11);
	assert.equal((await ask((reader, ctx) => reader.files({ url: MERGE }, ctx))).files.length, 6);
	for (const [url, words] of [
		["https://github.com/jj-vcs/jj/actions/runs/1/job/156249024004", "Process completed with exit code 1."],
		["https://gitlab.com/ann/cli/-/jobs/7", "ERROR: Job failed: exit code 1"],
	] as const) {
		const { text, cut } = await ask((reader, ctx) => reader.log({ url }, ctx));
		assert.ok(text.includes(words), url);
		assert.equal(cut, false);
	}
	// A fork's job is asked of the fork's project.
	assert.equal(forge.asked().at(-1)!.at(-1), "projects/ann%2Fcli/jobs/7/trace");
});

test("says why it can't read one, and sends nothing to a host nobody signed in to", async () => {
	const reads = (url: string, why: RegExp) =>
		assert.rejects(
			ask((reader, ctx) => reader.read({ url }, ctx)),
			why,
		);
	await reads("https://github.com/jj-vcs/jj/pull/1", /nothing with this number/);
	await reads("https://example.com/", /isn't a link to a pull request/);
	await reads("https://git.example.com/o/r/pull/1", /isn't signed in to git\.example\.com/);
	assert.ok(!forge.asked().some((args) => args[1] === "api" && args.includes("git.example.com")));
});

test("finds the repositories of a folder, and of the folders in it", async () => {
	const clone = (name: string, remote: string) => {
		const folder = join(dir, "work", name);
		mkdirSync(folder, { recursive: true });
		sh(folder, "git", "init", "-q");
		sh(folder, "git", "remote", "add", "origin", remote);
		return folder;
	};
	const api = clone("api", "git@github.com:o/api.git");
	clone("web", "https://gitlab.com/g/s/web.git");
	clone("elsewhere", "git@git.example.com:o/r.git");
	mkdirSync(join(dir, "work/notes"));
	const device = await server.host.root(async (root) => {
		const { thing } = await root.get(OneThing, { kind: ThisDevice.name });
		return until(thing, (id) => id !== "", within("this device", root));
	}, context);
	const find = (folder: string, machine: string = device) =>
		ask((reader, ctx) => reader.repositories({ machine, folder }, ctx));
	const expected = [
		{ name: "api", forge: "github", host: "github.com", project: "o/api" },
		{ name: "web", forge: "gitlab", host: "gitlab.com", project: "g/s/web" },
	];
	assert.deepEqual(await find(api), expected.slice(0, 1));
	assert.deepEqual(await find(join(dir, "work")), expected);
	assert.deepEqual(await find(join(dir, "work/notes")), []);
	assert.deepEqual(await find(join(dir, "gone")), []);
	assert.deepEqual(await find(api, "another"), []);
});
