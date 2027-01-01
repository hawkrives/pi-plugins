// The watcher on the server. A loop calls `check`, which does whatever is due: it searches each task's branches for MRs,
// looks at the watched ones, and sends their news to the task's session.

import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Ctx,
	contribute,
	defineFacet,
	forbidden,
	invalid,
	num,
	obj,
	opt,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	type Schema,
	type SessionId,
	sleep,
	str,
	unknown,
	until,
	Workspace,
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
import { gitlabCable } from "./cable.ts";
import { type Commands, NO_COMMANDS, orderText } from "./commands.ts";
import { Board, MrWatchHome, MrWatchKind, type Row } from "./contract.ts";
import { details } from "./details.ts";
import { FORGES, forgeOf, holdsWork, jj, projectOf, runner } from "./device.ts";
import { commentMark, showEyes } from "./eyes.ts";
import { type Forge, type Found, printable, signedIn } from "./forge.ts";
import { landed } from "./landed.ts";
import { Live } from "./live.ts";
import type { Memory, Repo, Seen } from "./memory.ts";
import { compose, composeEnd, composeIssue, label, NOTHING_LEFT } from "./message.ts";
import { messages } from "./messages.ts";
import { chosen, describe, drop, mute, otherOwner, Refusal, watchFor } from "./own.ts";
import { mrWatchPlugin } from "./plugin.ts";
import { isReady, type RepoMerge, repoMerge } from "./ready.ts";
import { isGitLabIssue, type MrRef, type Project, parseIssueUrl, parseMrUrl } from "./refs.ts";
import { isPass, type MrState, NOTHING_SEEN, outcome, settle } from "./state.ts";
import { ended, failed, newWatch, saw, type Timing, take, timing, type Watch, waited } from "./watch.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

// Version 2 (0.5.1): `marks`. Every field since version 1 is optional, so what it stored is already a version 2 value.
const MemoryValue = mrWatchPlugin.thingValue(MrWatchKind, "memory", {
	version: 2,
	// Only this file writes it, so only its shape is checked.
	schema: obj({
		tasks: arr(unknown()),
		watches: arr(unknown()),
		marks: opt(arr(unknown())),
	}) as unknown as Schema<Memory>,
	empty: { tasks: [], watches: [] },
	migrate: (old) => old as unknown as Memory,
});
const CommandsValue = mrWatchPlugin.thingValue(MrWatchKind, "commands", {
	version: 1,
	schema: obj({ on: bool(), prefix: str(), since: num(), person: str(), name: str() }),
	empty: NO_COMMANDS,
});
const EMPTY: Board = { rows: [], ready: [], problems: [] };
// Version 2 (0.5.1): a row's `muted`, `untilMerged` and `issue`; version 3 (0.6.0): its `name`, `archived` and
// `commands`, and a problem's `name`. All optional.
const BoardValue = mrWatchPlugin.thingValue(MrWatchKind, "board", {
	version: 3,
	schema: Board,
	empty: EMPTY,
	migrate: (old) => old as unknown as Board,
});

/** A test's waits are a fraction of the real ones. */
const SCALE = Number(process.env.PI_MR_WATCH_TIME_SCALE) || 1;
const TICK_MS = Math.max(100, 5000 * SCALE);

/** A test stands in for GitLab's websocket, on this device only. */
const CABLE = process.env.PI_MR_WATCH_CABLE;
/** What GitLab pushes, for as long as this server code is live. */
const live = new Live(
	CABLE?.startsWith("ws://127.0.0.1:") ? (host, token) => gitlabCable(CABLE, `https://${host}`, token) : undefined,
);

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
	// A finished task's watches go with it, also those asked for by hand.
	const finished = new Set(
		memory.tasks.map((task) => task.session).filter((id) => !seen.some((each) => each.session === id)),
	);
	const watches = memory.watches.filter(
		(watch) =>
			!finished.has(watch.session as SessionId) &&
			(watch.repo === "" ||
				seen.some((task) => task.session === watch.session && task.repos.some((repo) => repo.name === watch.repo))),
	);
	// Reactions already made stay remembered, to be taken off.
	return { tasks: seen, watches, marks: memory.marks ?? [] };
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
				const { url } = mr.ref;
				const known = memory.watches.find((watch) => watch.session === seen.session && watch.ref.url === url);
				if (known !== undefined) {
					// One the agent asked for first is this repository's too.
					if (known.repo === "" && !known.untilMerged) known.repo = repo.name;
					continue;
				}
				if (repo.dropped?.includes(url) || otherOwner(memory, url, seen.session) !== undefined) continue;
				// A command on it counts from when the task was first seen.
				memory.watches.push({ ...newWatch(seen.session, repo.name, mr.ref, now), since: seen.firstSeen });
			}
		}
	}
}

/** Has what was pushed looked at soon, and what is pushed looked at seldom. */
function follow(memory: Memory, t: Timing): void {
	const pushed = live.take();
	for (const watch of memory.watches) {
		if (pushed.has(watch.ref.url)) watch.nextAt = Math.min(watch.nextAt, Date.now() + t.settle);
	}
}

/** Subscribes to the GitLab MRs still open. */
async function listen(env: ExecutionEnv, memory: Memory, ctx: ServerCtx): Promise<void> {
	await live.follow(
		memory.watches.filter((watch) => !ended(watch)),
		async (host) => {
			const run = runner(env, "gitlab", host, ctx);
			const out = await run(["glab", "config", "get", "token", "--host", host]).catch(() => undefined);
			const token = out?.exitCode === 0 ? out.stdout.trim() : "";
			return token === "" ? undefined : token;
		},
	);
}

/** Looks at the watched MRs that are due, and at those whose news is about to be sent. */
async function look(env: ExecutionEnv, memory: Memory, t: Timing, commands: Commands, ctx: ServerCtx) {
	const now = Date.now();
	const due = memory.watches.filter(
		(watch) => (!ended(watch) && watch.nextAt <= now) || (waited(watch, now, t) && now - watch.lookedAt > t.fresh),
	);
	for (const group of byHost(due, (watch) => `${watch.ref.forge} ${watch.ref.host}`)) {
		const { forge: kind, host } = group[0]!.ref;
		const refs = [...new Map(group.map((watch) => [watch.ref.url, watch.ref])).values()];
		const answers = await forgeOf(env, host, ctx)
			.then(() => FORGES[kind].look(runner(env, kind, host, ctx), host, refs))
			.catch((error: unknown) => {
				ctx.abortSignal?.throwIfAborted();
				return refs.map(() => ({ error: why(error) }));
			});
		for (const watch of group) {
			const answer = answers[refs.findIndex((ref) => ref.url === watch.ref.url)];
			const next =
				answer === undefined || "error" in answer
					? failed(watch, answer?.error ?? "no answer", Date.now(), t)
					: saw(watch, answer.value, Date.now(), t, commands);
			// Pushes tell of changes: this look is only for what they miss.
			if (next.problem === "" && !ended(next) && live.covers(next.ref)) next.nextAt = Date.now() + t.pushedWait;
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
async function write(env: ExecutionEnv, memory: Memory, t: Timing, commands: Commands, ctx: ServerCtx) {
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
		if (events.some(isPass) && !ended(watch) && !watch.untilMerged) {
			const { forge: kind, host } = watch.ref;
			const overlap = await FORGES[kind].overlap(runner(env, kind, host, ctx), watch.ref).catch((error: unknown) => {
				ctx.abortSignal?.throwIfAborted();
				reportError(`mr-watch: couldn't compare ${watch.ref.url} with its target`, error, ctx);
				return undefined;
			});
			left = { openThreads: watch.state.openThreads, overlap: overlap ?? [], unchecked: overlap === undefined };
		}
		const id = `mr-watch:${watch.session}:${watch.ref.url}:${now}`;
		memory.watches[index] = {
			...emptied,
			sent: watch.sent + 1,
			outbox: {
				id,
				text:
					watch.state.issue !== undefined
						? composeIssue(watch.ref, events)
						: watch.untilMerged
							? composeEnd(watch.ref, events)
							: compose(watch.ref, events, left, commands.on ? commands.prefix : undefined),
				retryAt: 0,
			},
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

/**
 * Gives each owner the commands that wait, at once and in order, as the person who turned commands on. One whose session
 * is archived waits for it, at most as long as news does.
 */
async function give(memory: Memory, t: Timing, commands: Commands, ctx: ServerCtx): Promise<void> {
	const things = await ctx.get(Things, {});
	for (const watch of memory.watches) {
		const orders = watch.orders ?? [];
		// Off again: one given days later, once this is on, would surprise.
		if (!commands.on) watch.orders = [];
		if (!commands.on || orders.length === 0) continue;
		const session = watch.session as SessionId;
		const [row] = await things.archivedOf({ workspaces: [session] }, ctx);
		if (row === undefined || row.archived) {
			watch.orders = orders.filter((order) => Date.now() - order.at <= t.held);
			continue;
		}
		for (const order of orders) {
			if (order.retryAt > Date.now()) break;
			try {
				const control = await ctx.get(SessionControl, { session });
				await control.send(
					{
						text: orderText(order, commands.prefix),
						author: { kind: "person", person: commands.person as PersonId, name: commands.name },
						requestId: `mr-watch:command:${session}:${order.id}`,
						whenBusy: "steer",
					},
					ctx,
				);
				watch.orders = (watch.orders ?? []).filter((each) => each.id !== order.id);
				memory.marks ??= [];
				memory.marks.push(commentMark(watch, order.id));
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError("mr-watch: couldn't give a command", error, ctx);
				order.retryAt = Date.now() + t.shortestWait;
				break;
			}
		}
	}
}

/** The 👀 reactions, asked of each forge through its program on this device. */
async function react(env: ExecutionEnv, memory: Memory, t: Timing, commands: Commands, ctx: ServerCtx): Promise<void> {
	const things = await ctx.get(Things, {});
	const working = async (id: string) => {
		const session = id as SessionId;
		const [row] = await things.archivedOf({ workspaces: [session] }, ctx);
		if (row === undefined || row.archived) return undefined;
		try {
			const control = await ctx.get(SessionControl, { session });
			return (await control.answer({}, ctx)).state === "working";
		} catch {
			ctx.abortSignal?.throwIfAborted();
			return undefined;
		}
	};
	const on = async (ref: MrRef) => ({
		forge: await forgeOf(env, ref.host, ctx),
		run: runner(env, ref.forge, ref.host, ctx),
	});
	await showEyes(
		memory,
		commands.on,
		{ working },
		{
			eyes: async (ref) => {
				const { run } = await on(ref);
				return FORGES[ref.forge].eyes(run, ref);
			},
			react: async (ref, id, add) => {
				const { run } = await on(ref);
				await FORGES[ref.forge].react(run, ref, id, add);
			},
		},
		Date.now(),
		t,
		(error) => reportError("mr-watch: couldn't change a reaction", error, ctx),
	);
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
		const open = memory.watches.some(
			(watch) =>
				watch.session === seen.session && !watch.untilMerged && watch.state.issue === undefined && !ended(watch),
		);
		const task = tasks.find((each) => each.session === seen.session)!;
		// The checkouts of a task with a user of its own can't be read from here.
		if (open || task.machine !== undefined || seen.repos.every((repo) => repo.landed.length === 0)) {
			seen.ready = false;
			continue;
		}
		if (seen.judgeAt > Date.now()) continue;
		seen.judgeAt = Date.now() + t.shortestWait;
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

/**
 * Forgets the watches asked for by hand that nothing will come of: an MR ended a day ago, or a session that is deleted or
 * has been archived too long. A task's own stay until it is finished.
 */
async function prune(memory: Memory, t: Timing, ctx: ServerCtx): Promise<void> {
	const things = await ctx.get(Things, {});
	const now = Date.now();
	for (const watch of [...memory.watches]) {
		if (watch.repo !== "") continue;
		const [row] = await things.archivedOf({ workspaces: [watch.session as SessionId] }, ctx);
		const told = watch.pending.length === 0 && watch.outbox === undefined && (watch.orders ?? []).length === 0;
		const over = ended(watch) && told && now - watch.changedAt > t.keepEnded;
		const tooLong = watch.heldSince > 0 && now - watch.heldSince > t.held;
		if (row === undefined || over || tooLong) memory.watches.splice(memory.watches.indexOf(watch), 1);
	}
}

/** A refusal whose words the caller reads. */
const refused = (words: string) =>
	invalid("args", `mr-watch: ${words}`, { message: messages.message("refusal", words) });

/** `ref`'s state now, from a host the person is signed in to and no other. */
async function lookAt(env: ExecutionEnv, ref: MrRef, ctx: ServerCtx): Promise<MrState> {
	const run = runner(env, ref.forge, ref.host, ctx);
	if (!(await signedIn(run, ref.forge, ref.host))) {
		const program = ref.forge === "github" ? "gh" : "glab";
		throw new Refusal(
			`${program} isn't signed in to ${ref.host}, so it isn't contacted. If you know and trust that host, sign in with ` +
				`\`${program} auth login --hostname ${ref.host}\``,
		);
	}
	const [answer] = await FORGES[ref.forge].look(run, ref.host, [ref]);
	if (answer === undefined || "error" in answer) throw new Refusal(`${label(ref)}: ${answer?.error ?? "no answer"}`);
	return answer.value;
}

/** The sessions' names, and which are archived or deleted. */
async function sessionsOf(ids: readonly string[], ctx: ServerCtx) {
	const things = await ctx.get(Things, {});
	const names = new Map<string, string>();
	const gone = new Set<string>();
	for (const id of new Set(ids)) {
		const [row] = await things.archivedOf({ workspaces: [id as SessionId] }, ctx);
		// An archived workspace gives nobody anything, its name included: asking is refused.
		if (row === undefined || row.archived) {
			gone.add(id);
			continue;
		}
		const { info } = await ctx.get(Workspace, { workspace: id as SessionId });
		names.set(id, info.value.name);
	}
	return {
		gone: (id: string) => gone.has(id),
		title: (id: string) => names.get(id),
		nameOf: (id: string) => {
			const name = names.get(id);
			return name === undefined ? `session ${id}` : `session ${JSON.stringify(name)}`;
		},
	};
}

async function boardOf(memory: Memory, before: Board, ctx: ServerCtx): Promise<Board> {
	const { gone, title } = await sessionsOf(
		[
			...memory.watches.map((watch) => watch.session),
			...memory.tasks.flatMap((task) => (task.repos.some((repo) => repo.problem !== "") ? [task.session] : [])),
		],
		ctx,
	);
	const named = (id: string) => {
		// An archived session keeps the name it had.
		const name = title(id) ?? before.rows.find((row) => row.session === id)?.name;
		return name === undefined ? {} : { name };
	};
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
			muted: watch.muted === true,
			untilMerged: watch.untilMerged === true,
			issue: watch.state.issue !== undefined,
			...named(watch.session),
			archived: gone(watch.session),
			commands: watch.orders?.length ?? 0,
		};
	});
	return {
		rows,
		ready: memory.tasks.flatMap((task) => (task.ready ? [task.session] : [])),
		problems: memory.tasks.flatMap((task) =>
			task.repos.flatMap((repo) =>
				repo.problem === ""
					? []
					: [{ session: task.session, repo: repo.name, words: repo.problem, ...named(task.session) }],
			),
		),
	};
}

export default defineFacet((host) => {
	contribute(host, mrWatchPlugin.id("landed"), (self) => {
		self.contribute(MergedWorkSources, [landed]);
	});

	thingServer(host, MrWatchKind, {
		values: [MemoryValue, BoardValue, CommandsValue],
		implement: ({ thing, caller, self }) => {
			const stored = MemoryValue.at(self, thing);
			const board = BoardValue.at(self, thing);
			const settings = CommandsValue.at(self, thing);
			const shown = self.derive([settings.value], ([{ on, prefix }]) => ({ commands: on, prefix }));
			const machines = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);

			const deviceOf = async (ctx: ServerCtx): Promise<ExecutionEnv | undefined> => {
				const things = await ctx.get(Things, {});
				const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
				return (await reachMachine(things, machines.value, await things.pi({}, ctx), machine, ctx))?.env;
			};
			const save = async (memory: Memory, ctx: ServerCtx) => {
				await stored.update(() => memory, ctx);
				const next = await boardOf(memory, board.value.value, ctx);
				if (JSON.stringify(next) !== JSON.stringify(board.value.value)) await board.update(() => next, ctx);
			};
			const ownSession = (): SessionId => {
				if (caller.kind !== "agent") throw forbidden("mr-watch: only a session's agents watch MRs for it");
				return caller.session;
			};
			/** Runs `work` as the server, with nothing else changing what is remembered; its refusals reach the caller. */
			const asServer = <T>(work: (ctx: ServerCtx) => Promise<T>): Promise<T> =>
				queued(() =>
					runtime.value.host.root(async (ctx) => {
						try {
							return await work(ctx);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							throw refused(why(error));
						}
					}, BACKGROUND_CONTEXT),
				);
			const onDevice = async (ctx: ServerCtx): Promise<ExecutionEnv> => {
				const env = await deviceOf(ctx);
				if (env === undefined) throw new Refusal("this device can't be reached");
				return env;
			};
			const refOf = (url: string): MrRef => {
				const ref = parseMrUrl(url) ?? parseIssueUrl(url);
				if (ref === undefined) {
					if (isGitLabIssue(url)) throw new Refusal("GitLab issues can't be watched yet.");
					throw new Refusal(
						`${url} isn't a link to an MR, PR or issue; give https://…/-/merge_requests/<n>, https://…/pull/<n> or ` +
							"https://…/issues/<n>",
					);
				}
				return ref;
			};

			/** Changes the watch `session` has of `url`; one already gone needs nothing. */
			const change = (session: SessionId, url: string, work: (memory: Memory, watch: Watch) => void) =>
				asServer(async (ctx) => {
					const memory = structuredClone(stored.value.value);
					const watch = memory.watches.find((each) => each.session === session && each.ref.url === url);
					if (watch !== undefined) work(memory, watch);
					await save(memory, ctx);
					return null;
				});

			const check = async (ctx: ServerCtx) => {
				const home = (await ctx.get(OneThing, { kind: TasksKind.name })).thing;
				const id = await until(home, (value) => value !== "", ctx);
				const tasksThing = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
				const tasks = await until(withTicks(tasksThing, "manage")!.tasks, () => true, ctx);

				const t = timing(SCALE);
				const memory = remember(structuredClone(stored.value.value), tasks, Date.now());
				const commands = settings.value.value;
				if (tasks.length > 0 || memory.watches.length > 0 || (memory.marks ?? []).length > 0) {
					const env = await deviceOf(ctx);
					if (env === undefined) return;
					await search(env, memory, tasks, t, ctx);
					follow(memory, t);
					await look(env, memory, t, commands, ctx);
					await listen(env, memory, ctx);
					await write(env, memory, t, commands, ctx);
					await prune(memory, t, ctx);
					// Written before it is sent: a restart in between sends the same message, which arrives once.
					await save(memory, ctx);
					await send(memory, t, ctx);
					await give(memory, t, commands, ctx);
					await react(env, memory, t, commands, ctx);
					await judge(env, memory, tasks, t, ctx);
				} else live.close();
				await save(memory, ctx);
			};

			return {
				board: () => board.value,
				settings: () => shown,
				configure: async ({ commands, prefix }, { principal }) => {
					// The signed-in person whose call this is: commands go in under their name, and nobody else's.
					if (principal?.kind !== "person") throw forbidden("mr-watch: only a person turns commands on");
					const { person, name } = principal;
					await queued(() =>
						runtime.value.host.root(async (ctx) => {
							const now = settings.value.value;
							// Comments written while it was off, or under another prefix, don't count.
							const since = now.on && now.prefix === prefix ? now.since : Date.now();
							await settings.update(() => ({ on: commands, prefix, since, person, name }), ctx);
						}, BACKGROUND_CONTEXT),
					);
					return null;
				},
				check: async () => {
					await queued(() => runtime.value.host.root(check, BACKGROUND_CONTEXT));
					return null;
				},

				muteFor: ({ session, url, muted }) => change(session, url, (memory, watch) => mute(memory, watch, muted)),
				stopFor: ({ session, url }) => change(session, url, drop),

				watch: async ({ url, untilMerged, take }) => {
					const session = ownSession();
					return asServer(async (ctx) => {
						const ref = refOf(url);
						const state = settle(NOTHING_SEEN, await lookAt(await onDevice(ctx), ref, ctx));
						const memory = structuredClone(stored.value.value);
						const { gone, nameOf } = await sessionsOf(
							memory.watches.map((watch) => watch.session),
							ctx,
						);
						const ask = { session, untilMerged: untilMerged === true, take: take === true };
						const text = watchFor(memory, ref, state, ask, gone, nameOf, Date.now(), timing(SCALE));
						await save(memory, ctx);
						return { text };
					});
				},
				unwatch: async ({ url }) => {
					const session = ownSession();
					return asServer(async (ctx) => {
						const memory = structuredClone(stored.value.value);
						const watch = chosen(memory, refOf(url).url, session);
						drop(memory, watch);
						await save(memory, ctx);
						return { text: `Stopped watching ${label(watch.ref)}.` };
					});
				},
				mute: async ({ url, muted }) => {
					const session = ownSession();
					return asServer(async (ctx) => {
						const memory = structuredClone(stored.value.value);
						const watch = chosen(memory, refOf(url).url, session);
						mute(memory, watch, muted);
						await save(memory, ctx);
						return { text: `${muted ? "Muted" : "Unmuted"} ${label(watch.ref)}.` };
					});
				},
				list: async () =>
					asServer(async (ctx) => {
						const memory = stored.value.value;
						const { nameOf } = await sessionsOf(
							memory.watches.map((watch) => watch.session),
							ctx,
						);
						return { text: describe(memory, nameOf) || "Nothing is watched." };
					}),
				show: async ({ url }) =>
					asServer(async (ctx) => {
						const ref = refOf(url);
						return { text: details(ref, await lookAt(await onDevice(ctx), ref, ctx)) };
					}),
			};
		},
	});

	// The loop runs from the start, whether or not a page asks for the thing.
	contribute(host, mrWatchPlugin.id("run"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			ctx.abortSignal?.addEventListener("abort", () => live.close());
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
