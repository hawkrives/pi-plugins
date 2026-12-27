// The watcher on the server. A loop calls `check`, which does whatever is due: it searches each task's branches for MRs,
// looks at the watched ones, and sends their news to the task's session.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	defineFacet,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	type Schema,
	type SessionId,
	sleep,
	unknown,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	admitOwner,
	type ExecutionEnv,
	OneThing,
	ServerRuntime,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { MergedWorkSources } from "../tasks/contract.server.ts";
import { type Task, TasksKind } from "../tasks/contract.ts";
import { Board, MrWatchHome, MrWatchKind, type Row } from "./contract.ts";
import { FORGES, forgeOf, holdsWork, jj, projectOf, runner } from "./device.ts";
import { type Forge, type Found, printable } from "./forge.ts";
import { landed } from "./landed.ts";
import { compose, label, NOTHING_LEFT } from "./message.ts";
import { mrWatchPlugin } from "./plugin.ts";
import { isReady, type RepoMerge, repoMerge } from "./ready.ts";
import type { Project } from "./refs.ts";
import { isPass, outcome } from "./state.ts";
import { ended, failed, newWatch, saw, type Timing, take, timing, type Watch, waited } from "./watch.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** What is remembered of one repository of a task. */
type Repo = {
	name: string;
	nextSearch: number;
	failures: number;
	/** Why its branch can't be searched; empty while it can. */
	problem: string;
	/** The heads of MRs that merged into the default branch since the task was first seen. */
	landed: string[];
};
type Seen = { session: SessionId; firstSeen: number; repos: Repo[]; ready: boolean; judgeAt: number };
type Memory = { tasks: Seen[]; watches: Watch[] };

const MemoryValue = mrWatchPlugin.thingValue(MrWatchKind, "memory", {
	version: 1,
	// Only this file writes it, so only its shape is checked.
	schema: obj({ tasks: arr(unknown()), watches: arr(unknown()) }) as unknown as Schema<Memory>,
	empty: { tasks: [], watches: [] },
});
const EMPTY: Board = { rows: [], ready: [], problems: [] };
const BoardValue = mrWatchPlugin.thingValue(MrWatchKind, "board", {
	version: 1,
	schema: Board,
	empty: EMPTY,
});

/** A test's waits are a fraction of the real ones. */
const SCALE = Number(process.env.PI_MR_WATCH_TIME_SCALE) || 1;
const TICK_MS = Math.max(100, 5000 * SCALE);

/** One check at a time. */
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(change: () => Promise<T>): Promise<T> {
	const next = queue.then(change, change);
	queue = next.catch(() => undefined);
	return next;
}

const why = (error: unknown) => printable(error instanceof Error ? error.message : String(error));

/** `items` in groups of one forge and host. */
function byHost<T>(items: readonly T[], key: (item: T) => string): T[][] {
	const groups = new Map<string, T[]>();
	for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
	return [...groups.values()];
}

/** The task's repositories remembered, and its watches', brought up to date with the tasks there are now. */
function remember(memory: Memory, tasks: readonly Task[], now: number): Memory {
	const seen = tasks.map((task): Seen => {
		const old = memory.tasks.find((each) => each.session === task.session);
		return {
			session: task.session,
			firstSeen: old?.firstSeen ?? now,
			ready: old?.ready ?? false,
			judgeAt: old?.judgeAt ?? 0,
			repos: task.repos.map(
				(repo) =>
					old?.repos.find((each) => each.name === repo.name) ?? {
						name: repo.name,
						nextSearch: now,
						failures: 0,
						problem: "",
						landed: [],
					},
			),
		};
	});
	const watches = memory.watches.filter((watch) =>
		seen.some((task) => task.session === watch.session && task.repos.some((repo) => repo.name === watch.repo)),
	);
	return { tasks: seen, watches };
}

/** Searches the branches that are due for MRs, and starts watching the new ones. */
async function search(
	env: ExecutionEnv,
	memory: Memory,
	tasks: readonly Task[],
	t: Timing,
	ctx: ServerCtx,
): Promise<void> {
	const now = Date.now();
	type Due = { seen: Seen; repo: Repo; branch: string; project: Project; forge: Forge };
	const due: Due[] = [];
	const searched = (repo: Repo, seen: Seen, error: string) => {
		repo.failures = error === "" ? 0 : repo.failures + 1;
		repo.problem = repo.failures >= 5 ? error : repo.failures === 0 ? "" : repo.problem;
		const quiet = (now - seen.firstSeen) / 20;
		repo.nextSearch = now + Math.min(t.longestSearch, Math.max(t.shortestWait, quiet));
	};
	for (const seen of memory.tasks) {
		const task = tasks.find((each) => each.session === seen.session)!;
		for (const repo of seen.repos) {
			const open = memory.watches.some(
				(watch) => watch.session === seen.session && watch.repo === repo.name && !ended(watch),
			);
			if (open || repo.nextSearch > now) continue;
			const { source, bookmark } = task.repos.find((each) => each.name === repo.name)!;
			try {
				const project = await projectOf(env, source, ctx);
				// A remote on no forge has no MRs to find.
				if (project === undefined) searched(repo, seen, "");
				else due.push({ seen, repo, branch: bookmark, project, forge: await forgeOf(env, project.host, ctx) });
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				searched(repo, seen, why(error));
			}
		}
	}
	for (const group of byHost(due, (each) => `${each.forge.kind} ${each.project.host}`)) {
		const { forge, project } = group[0]!;
		const asked = group.map((each) => ({ project: each.project.project, branch: each.branch }));
		const answers = await forge
			.find(runner(env, forge.kind, project.host, ctx), project.host, asked)
			.catch((error: unknown) => {
				ctx.abortSignal?.throwIfAborted();
				return asked.map(() => ({ error: why(error) }));
			});
		for (const [index, { seen, repo }] of group.entries()) {
			const answer = answers[index];
			if (answer === undefined || "error" in answer) {
				searched(repo, seen, answer?.error ?? "no answer");
				continue;
			}
			searched(repo, seen, "");
			// What ended before the task was first seen is not this task's work.
			const own = answer.value.filter((mr: Found) => mr.lifecycle === "open" || (mr.endedAt ?? 0) >= seen.firstSeen);
			repo.landed = own.flatMap((mr) => (mr.lifecycle === "merged" && mr.intoDefault ? [mr.head] : []));
			for (const mr of own) {
				if (memory.watches.some((watch) => watch.session === seen.session && watch.ref.url === mr.ref.url))
					continue;
				memory.watches.push(newWatch(seen.session, repo.name, mr.ref, now));
			}
		}
	}
}

/** Looks at the watched MRs that are due, and at those whose news is about to be sent. */
async function look(env: ExecutionEnv, memory: Memory, t: Timing, ctx: ServerCtx): Promise<void> {
	const now = Date.now();
	const due = memory.watches.filter(
		(watch) => (!ended(watch) && watch.nextAt <= now) || (waited(watch, now, t) && now - watch.lookedAt > t.fresh),
	);
	for (const group of byHost(due, (watch) => `${watch.ref.forge} ${watch.ref.host}`)) {
		const { forge: kind, host } = group[0]!.ref;
		const answers = await forgeOf(env, host, ctx)
			.then(() =>
				FORGES[kind].look(
					runner(env, kind, host, ctx),
					host,
					group.map((watch) => watch.ref),
				),
			)
			.catch((error: unknown) => {
				ctx.abortSignal?.throwIfAborted();
				return group.map(() => ({ error: why(error) }));
			});
		for (const [index, watch] of group.entries()) {
			const answer = answers[index];
			const next =
				answer === undefined || "error" in answer
					? failed(watch, answer?.error ?? "no answer", Date.now(), t)
					: saw(watch, answer.value, Date.now(), t);
			memory.watches[memory.watches.indexOf(watch)] = next;
			// Once it is over, what merged can be read, and the branch may get another.
			if (!ended(watch) && ended(next)) {
				const repo = memory.tasks
					.find((each) => each.session === watch.session)
					?.repos.find((each) => each.name === watch.repo);
				if (repo !== undefined) repo.nextSearch = 0;
			}
		}
	}
}

/** Writes a message for each watch whose news has waited long enough; `save`d before it is sent. */
async function write(env: ExecutionEnv, memory: Memory, t: Timing, ctx: ServerCtx): Promise<void> {
	const things = await ctx.get(Things, {});
	for (const [index, watch] of memory.watches.entries()) {
		const now = Date.now();
		if (watch.outbox !== undefined || !waited(watch, now, t)) continue;
		const [row] = await things.archivedOf({ workspaces: [watch.session as SessionId] }, ctx);
		if (row === undefined || row.archived) {
			// It waits for the session to be restored, but not for ever.
			const heldSince = watch.heldSince || now;
			memory.watches[index] = now - heldSince > t.held ? take(watch).watch : { ...watch, heldSince };
			continue;
		}
		// Only from a fresh look: what is no longer true is dropped.
		if (now - watch.lookedAt > t.fresh) continue;
		const { events, watch: emptied } = take(watch);
		if (events.length === 0) {
			memory.watches[index] = emptied;
			continue;
		}
		let left = NOTHING_LEFT;
		if (events.some(isPass) && !ended(watch)) {
			const { forge: kind, host } = watch.ref;
			const overlap = await FORGES[kind].overlap(runner(env, kind, host, ctx), watch.ref).catch((error: unknown) => {
				ctx.abortSignal?.throwIfAborted();
				reportError(`mr-watch: couldn't compare ${watch.ref.url} with its target`, error, ctx);
				return undefined;
			});
			left = { openThreads: watch.state.openThreads, overlap: overlap ?? [], unchecked: overlap === undefined };
		}
		const id = `mr-watch:${watch.ref.url}:${now}`;
		memory.watches[index] = {
			...emptied,
			sent: watch.sent + 1,
			outbox: { id, text: compose(watch.ref, events, left), retryAt: 0 },
		};
	}
}

/** Sends what is written. One that fails stays, and goes again with the same id. */
async function send(memory: Memory, t: Timing, ctx: ServerCtx): Promise<void> {
	for (const [index, watch] of memory.watches.entries()) {
		if (watch.outbox === undefined || watch.outbox.retryAt > Date.now()) continue;
		const session = watch.session as SessionId;
		try {
			const control = await ctx.get(SessionControl, { session });
			await control.send(
				{
					text: watch.outbox.text,
					author: { kind: "plugin", plugin: mrWatchPlugin.name, name: "MR watch" },
					requestId: watch.outbox.id,
					whenBusy: "followUp",
				},
				ctx,
			);
			const { outbox: _, ...rest } = watch;
			memory.watches[index] = rest;
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("mr-watch: couldn't send a message", error, ctx);
			memory.watches[index] = { ...watch, outbox: { ...watch.outbox, retryAt: Date.now() + t.shortestWait } };
		}
	}
}

/** Marks each task whose work has all merged. */
async function judge(
	env: ExecutionEnv,
	memory: Memory,
	tasks: readonly Task[],
	t: Timing,
	ctx: ServerCtx,
): Promise<void> {
	for (const seen of memory.tasks) {
		const open = memory.watches.some((watch) => watch.session === seen.session && !ended(watch));
		if (open || seen.repos.every((repo) => repo.landed.length === 0)) {
			seen.ready = false;
			continue;
		}
		if (seen.judgeAt > Date.now()) continue;
		seen.judgeAt = Date.now() + t.shortestWait;
		const task = tasks.find((each) => each.session === seen.session)!;
		try {
			const repos: RepoMerge[] = [];
			for (const repo of seen.repos) {
				const dir = `${task.folder}/${repo.name}`;
				const head = `${JSON.stringify(task.slug)}@`;
				const beyond = (heads: readonly string[]) =>
					holdsWork(env, dir, head, ["trunk()", ...heads.map((id) => `present(${id})`)].join(" | "), ctx);
				let merge = await repoMerge(repo.landed, beyond);
				// The merged head may have commits made on the forge, which the clone doesn't have yet.
				if (merge === "not_merged" && repo.landed.length > 0) {
					await jj(env, dir, ["git", "fetch"], ctx);
					merge = await repoMerge(repo.landed, beyond);
				}
				repos.push(merge);
			}
			seen.ready = isReady(repos);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			seen.ready = false;
			reportError(`mr-watch: couldn't check whether ${task.name} is ready to finish`, error, ctx);
		}
	}
}

function boardOf(memory: Memory): Board {
	const rows = memory.watches.map((watch): Row => {
		const { pipeline } = watch.state;
		return {
			session: watch.session as SessionId,
			repo: watch.repo,
			label: label(watch.ref),
			url: watch.ref.url,
			lifecycle: watch.state.lifecycle,
			pipeline: pipeline === undefined ? "none" : (outcome(pipeline) ?? "running"),
			conflict: watch.state.conflict === true,
			held: watch.heldSince > 0,
			problem: watch.problem,
		};
	});
	return {
		rows,
		ready: memory.tasks.flatMap((task) => (task.ready ? [task.session] : [])),
		problems: memory.tasks.flatMap((task) =>
			task.repos.flatMap((repo) =>
				repo.problem === "" ? [] : [{ session: task.session, repo: repo.name, words: repo.problem }],
			),
		),
	};
}

export default defineFacet((host) => {
	contribute(host, mrWatchPlugin.id("landed"), (self) => {
		self.contribute(MergedWorkSources, [landed]);
	});

	thingServer(host, MrWatchKind, {
		values: [MemoryValue, BoardValue],
		implement: ({ thing, self }) => {
			const stored = MemoryValue.at(self, thing);
			const board = BoardValue.at(self, thing);
			const machines = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);

			const check = async (ctx: ServerCtx) => {
				const things = await ctx.get(Things, {});
				const home = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
				const id = await until(home, (value) => value !== "", ctx);
				const tasksThing = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
				const tasks = await until(withTicks(tasksThing, "manage")!.tasks, () => true, ctx);

				const t = timing(SCALE);
				const memory = remember(structuredClone(stored.value.value), tasks, Date.now());
				const save = async () => {
					await stored.update(() => memory, ctx);
					const next = boardOf(memory);
					if (JSON.stringify(next) !== JSON.stringify(board.value.value)) await board.update(() => next, ctx);
				};
				if (tasks.length > 0) {
					const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
					const at = await reachMachine(things, machines.value, await things.pi({}, ctx), machine, ctx);
					if (at === undefined) return;
					await search(at.env, memory, tasks, t, ctx);
					await look(at.env, memory, t, ctx);
					await write(at.env, memory, t, ctx);
					// Written before it is sent: a restart in between sends the same message, which arrives once.
					await save();
					await send(memory, t, ctx);
					await judge(at.env, memory, tasks, t, ctx);
				}
				await save();
			};

			return {
				board: () => board.value,
				check: async () => {
					await queued(() => runtime.value.host.root(check, BACKGROUND_CONTEXT));
					return null;
				},
			};
		},
	});

	// The loop runs from the start, whether or not a page asks for the thing.
	contribute(host, mrWatchPlugin.id("run"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			const step = async () => {
				await runtime.value.host.root(async (root) => {
					const own = (await root.get(OneThing, { kind: MrWatchKind.name })).thing.value;
					if (own === "") return;
					const found = await root.get(MrWatchKind.contract, { workspace: PI_WORKSPACE, thing: own as never });
					await withTicks(found, "manage")!.check({}, root);
				}, ctx);
			};
			void (async () => {
				while (ctx.abortSignal?.aborted !== true) {
					await sleep(TICK_MS, ctx);
					await step().catch((error: unknown) => {
						if (ctx.abortSignal?.aborted !== true) reportError("mr-watch: a check failed", error, ctx);
					});
				}
			})().catch(() => undefined);
		});
	});

	host.serve(
		MrWatchHome,
		(_params, _principal, _admitted, self) => ({ thing: self.get(OneThing, { kind: MrWatchKind.name }).thing }),
		{ admit: admitOwner },
	);
});
