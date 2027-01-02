// The buttons MR watch offers Replies, as a task goes from nothing done to merged, with real jj repositories.

import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Fitting } from "../../replies/contract.ts";
import { TasksKind } from "../../tasks/contract.ts";
import { sh } from "../../tasks/test/clones.ts";
import { installed } from "../../tasks/test/installed.ts";
import { fakeForge } from "./forge-stub.ts";
import { forgeClone, push } from "./setup.ts";

const SCALE = 0.02;
const now = () => new Date().toISOString();

test(
	"offers to open a request, to view it, and to finish, as a task's work moves on",
	{ timeout: 180_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-mr-replies-")));
		const forge = fakeForge(dir);
		process.env.PI_MR_WATCH_TIME_SCALE = String(SCALE);
		const t = await testServer({ plugins: await installed(dir, ["jj", "tasks", "mr-watch", "replies"]) }, context);
		const seeded = (name: KindName) =>
			t.host.root(async (ctx) => {
				const thing = (await ctx.get(OneThing, { kind: name })).thing;
				return until(thing, (id) => id !== "", within(name, ctx));
			}, context);
		try {
			const api = forgeClone(dir, "github.com", "o/api");
			const ann = await owner(t, context);
			const tasksThing = await seeded(TasksKind.name);
			const folder = join(dir, "tasks", "fix", "api");
			const client = await t.client(ann, context);
			const asOwner = <T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => client.root(run, context);

			const session: SessionId = await asOwner(async (ctx) => {
				const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: tasksThing as never });
				const tasks = withTicks(found, "manage")!;
				await tasks.configure(
					{ roots: [join(dir, "clones")], folder: join(dir, "tasks"), bookmark: "ann/{task}" },
					ctx,
				);
				return (await tasks.create({ name: "Fix", prompt: "", sources: [api] }, ctx)).session;
			});

			const ours = (ids: readonly string[]) =>
				ids.filter((id) => id.startsWith("natsume.mr-watch.") || id === "tung.replies.archive").sort();
			/** Waits until the buttons that fit are `wanted`, as the watcher takes a moment to learn of a request. */
			const offers = (...wanted: string[]) =>
				asOwner(async (ctx) => {
					const fitting = await ctx.get(Fitting, { session });
					let seen: string[] = [];
					for (let tries = 0; tries < 100; tries++) {
						seen = ours((await fitting.now({}, ctx)).map(({ id }) => id));
						if (JSON.stringify(seen) === JSON.stringify(wanted.sort())) return;
						await delay(200);
					}
					assert.deepEqual(seen, wanted);
				});

			await offers("tung.replies.archive");

			writeFileSync(join(folder, "a"), "a\n");
			await offers("natsume.mr-watch.open-request");

			const head = push(folder, "ann/fix", "b");
			forge.write([{ repo: "o/api", number: 1, branch: "ann/fix", head }]);
			await offers("natsume.mr-watch.view-request");

			// Merged as it is: the default branch gets the commits.
			sh(folder, "jj", "bookmark", "track", "main@origin");
			sh(folder, "jj", "bookmark", "set", "main", "-r", "@-");
			sh(folder, "jj", "git", "push", "--bookmark", "main");
			forge.write([{ repo: "o/api", number: 1, branch: "ann/fix", head, state: "MERGED", endedAt: now() }]);
			await offers("natsume.mr-watch.finish-task");
		} finally {
			await t.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
