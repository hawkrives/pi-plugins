// Coordinators and workers on the server: what a coordinator's and a worker's agents call. A worker is a task of its own
// that records its coordinator. The two message each other through Agent to agent; what this plugin sends by itself are
// the notices of a worker's runs. Both are counted, and past `UNSEEN_MAX` without a person the pair is paused.

import {
	type Ctx,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type ServerInput, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type Notice, type Task, UNSEEN_MAX, type Worker, type WorkerInput } from "./contract.ts";
import { slugOf } from "./repos.ts";
import { refused } from "./run.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

export type WorkerDeps = {
	readonly tasks: () => readonly Task[];
	/** Rewrites the record in one change. */
	readonly change: (to: (now: Task[]) => Task[]) => Promise<unknown>;
	/** The calling agents' session. */
	readonly caller: () => SessionId;
	/** The person who said yes to the calling agents' request to start workers. */
	readonly allowed: (request: RequestId, asking: ServerCtx) => Promise<PersonId>;
	/** Makes a task for `person`, as `start` does. */
	readonly start: (
		task: {
			name: string;
			text: string;
			sources: readonly string[];
			model: ModelChoice | undefined;
			worker: { readonly of: Task; readonly fromIt: boolean };
			like: SessionId;
		},
		person: PersonId,
		author: ServerInput["author"],
	) => Promise<{ session: SessionId }>;
	readonly server: <T>(run: (ctx: ServerCtx) => Promise<T>) => Promise<T>;
	/** What has the name `slug` already, on disk or in one of the clones at `sources`; none: it is free. */
	readonly taken: (slug: string, sources: readonly string[]) => Promise<string | undefined>;
};

/**
 * A worker's name, its folder's too: its coordinator's, cut as much as it takes, then its own, whole. `slug` of a task
 * is at most 60 characters and a worker's own name at most 40.
 */
export function workerSlug(coordinator: string, name: string): string {
	const own = slugOf(name);
	return `${coordinator.slice(0, 59 - own.length).replace(/-+$/, "")}-${own}`;
}

const PAUSED =
	`${UNSEEN_MAX} messages and notices have passed with no person writing to either of you, so they stop here. ` +
	"Don't answer this: wait for the person, who can write to either session to go on. News of a worker that comes " +
	"meanwhile isn't sent: once the person writes, look at `workers`.";

/** A worker and its coordinator message each other, which would lead out of the task's own user. */
const APART = "A task with a user of its own can't have workers: use subagents, or propose a task.";

/** What the worker is told it is, after its prompt. */
function brief(coordinator: Task): string {
	return (
		`You are a worker of the task ${JSON.stringify(coordinator.name)}, whose agent is session ${coordinator.session}. ` +
		"It hears by itself when your turn ends, with your answer, so put what it needs in your answer. Message it " +
		`with pi__agent_to_agent__messages__send only for what can't wait. Its messages come from it, not from the person.`
	);
}

export function workerMethods({ tasks, change, caller, allowed, start, server, taken }: WorkerDeps) {
	const taskOf = (session: SessionId) => tasks().find((task) => task.session === session);
	/**
	 * The workers whose counts a message between `a` and `b` goes on: a worker's, with its coordinator; both, between
	 * two workers of one coordinator; none otherwise.
	 */
	const pairs = (a: SessionId, b: SessionId): Task[] => {
		const [one, other] = [taskOf(a), taskOf(b)];
		if (one?.coordinator === b) return [one];
		if (other?.coordinator === a) return [other];
		const siblings = one?.coordinator !== undefined && one.coordinator === other?.coordinator;
		return siblings ? [one, other!] : [];
	};
	const set = (session: SessionId, values: Partial<Task>) =>
		change((now) => now.map((task) => (task.session === session ? { ...task, ...values } : task)));

	const send = (to: SessionId, text: string, from: Task, requestId: string) =>
		server(async (ctx) => {
			const author = { kind: "agent", session: from.session, name: from.name } as const;
			await (await ctx.get(SessionControl, { session: to })).send(
				{ text, author, requestId, whenBusy: "followUp" },
				ctx,
			);
		});
	/** Counts one message or notice of `worker`'s pair; at the last one, the coordinator is told why they stop. */
	const count = async (worker: Task): Promise<void> => {
		// Counted in the change itself: two at once must count twice.
		let unseen = 0;
		await change((now) =>
			now.map((task) => {
				if (task.session !== worker.session) return task;
				unseen = (task.unseen ?? 0) + 1;
				return { ...task, unseen };
			}),
		);
		if (unseen === UNSEEN_MAX) {
			await send(
				worker.coordinator!,
				PAUSED,
				worker,
				`tasks:paused:${worker.session}:${worker.heardHere ?? 0}:${worker.heardAbove ?? 0}`,
			);
		}
	};
	const paused = (worker: Task) => (worker.unseen ?? 0) >= UNSEEN_MAX;

	return {
		startWorkers: async (
			{ request, workers }: { request: string; workers: readonly WorkerInput[] },
			asking: ServerCtx,
		) => {
			const session = caller();
			const person = await allowed(request as RequestId, asking);
			const coordinator = taskOf(session);
			if (coordinator === undefined) throw refused("this session has no task");
			if (coordinator.coordinator !== undefined) throw refused("a worker can't have workers");
			if (coordinator.machine !== undefined) throw refused(APART);
			const author = { kind: "agent", session, name: coordinator.name } as const;
			const started = [];
			// One at a time: each makes workspaces in the same clones.
			for (const { name, sources, prompt, from, model } of workers) {
				const full = workerSlug(coordinator.slug, name);
				const text = `A person read this prompt and allowed this task to start with it.\n\n${prompt}\n\n${brief(coordinator)}`;
				const worker = { of: coordinator, fromIt: from === "coordinator" };
				try {
					if (slugOf(name) === "") throw refused("The name needs a letter or a digit.");
					const made = await start({ name: full, text, sources, model, worker, like: session }, person, author);
					started.push({ name: full, session: made.session });
				} catch (error) {
					started.push({ name: full, error: error instanceof Error ? error.message : String(error) });
				}
			}
			return started;
		},
		checkWorkers: async ({ workers }: { workers: readonly WorkerInput[] }) => {
			const coordinator = taskOf(caller());
			if (coordinator === undefined) return "This session has no task: only a task can have workers.";
			if (coordinator.coordinator !== undefined) return "A worker can't have workers.";
			if (coordinator.machine !== undefined) return APART;
			const names = new Set<string>();
			for (const { name, sources } of workers) {
				if (slugOf(name) === "") return `${JSON.stringify(name)}: a name needs a letter or a digit.`;
				// As `start` will name its folder.
				const slug = slugOf(workerSlug(coordinator.slug, name));
				if (names.has(slug)) return `Two workers would be named ${slug}: give each its own name.`;
				names.add(slug);
				const has = await taken(slug, sources);
				if (has !== undefined) return `${has}: give the worker ${JSON.stringify(name)} another name.`;
			}
			return "";
		},
		workers: async (_args: unknown, _ctx: ServerCtx): Promise<Worker[]> => {
			const session = caller();
			const own = tasks().filter((task) => task.coordinator === session);
			return server(async (ctx) => {
				const things = await ctx.get(Things, {});
				return Promise.all(
					own.map(async (task) => {
						const read = await (await ctx.get(SessionControl, { session: task.session }))
							.answer({ entries: 20 }, ctx)
							.catch(() => undefined);
						const answer = read?.answers.at(-1)?.text.slice(0, 4000);
						const [row] = await things.archivedOf({ workspaces: [task.session] }, ctx);
						const archived = row === undefined || row.archived;
						// A session archived or deleted by hand does nothing, and Pi gives no Workspace for it.
						const place = archived
							? undefined
							: await ctx.get(Workspace, { workspace: task.session as string as WorkspaceId });
						const activity =
							place?.activity === undefined
								? undefined
								: await until(place.activity, () => true, ctx).catch(() => undefined);
						const state = task.waiting
							? "needs-you"
							: activity?.attention === "failed" || activity?.attention === "working"
								? activity.attention
								: "idle";
						return {
							name: task.name,
							session: task.session,
							repos: task.repos.map(({ name }) => name),
							state,
							paused: paused(task),
							archived,
							...(answer === undefined ? {} : { answer }),
						} as const;
					}),
				);
			});
		},
		notice: async ({ kind, text, id }: Notice) => {
			const worker = taskOf(caller());
			if (worker?.coordinator === undefined) return null;
			const waiting = kind === "needs-you";
			if ((worker.waiting ?? false) !== waiting) await set(worker.session, { waiting });
			if (kind === "resumed") return null;
			const now = taskOf(worker.session)!;
			if (paused(now)) return null;
			await send(worker.coordinator, text, worker, `tasks:notice:${worker.session}:${id}`);
			await count(now);
			return null;
		},
		mayTell: async ({ to }: { to: SessionId }) => !pairs(caller(), to).some(paused),
		told: async ({ to }: { to: SessionId }) => {
			for (const worker of pairs(caller(), to)) await count(worker);
			return null;
		},
		heard: async ({ input }: { input: number }) => {
			const session = caller();
			await change((now) =>
				now.map((task) => {
					if (task.coordinator === undefined) return task;
					const side =
						task.session === session ? "heardHere" : task.coordinator === session ? "heardAbove" : undefined;
					if (side === undefined || input <= (task[side] ?? 0)) return task;
					return { ...task, unseen: 0, [side]: input };
				}),
			);
			return null;
		},
	};
}
