// The tasks on the server: their record, what makes and finishes them on this device, and the Changes tab's backend for
// their folders. A task's session lives in a project named Tasks, made at the first task.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	defineFacet,
	forbidden,
	idOf,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequests,
	sessionOf,
	str,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	admitOwner,
	type ExecutionEnv,
	makeWorkspace,
	OneThing,
	RequestOutcomeOf,
	ServerRuntime,
	serveRequestTypes,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { type VcsBackend, VcsBackends, vcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import { AgentKind, type ServerInput, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { taskBackend } from "./backend.ts";
import { MergedWorkSources } from "./contract.server.ts";
import {
	AddRequest,
	type FinishReport,
	FinishRequest,
	leftBy,
	Settings,
	StartRequest,
	StartWorkersRequest,
	Task,
	type TaskRepo,
	TasksHome,
	TasksKind,
} from "./contract.ts";
import { othersIn } from "./files.ts";
import { MARKER, markerText } from "./marker.ts";
import { tasksPlugin } from "./plugin.ts";
import { findRepos, folderName, fullPath, slugOf } from "./repos.ts";
import { refused } from "./run.ts";
import { addRepo, committedHead, finishRepo, namedIn, stateOf, undoRepo } from "./work.ts";
import { workerMethods } from "./workers.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** Version 2: a task may be a worker (`coordinator` and what goes with it, all optional). */
const TasksValue = tasksPlugin.thingValue(TasksKind, "list", {
	version: 2,
	schema: arr(Task),
	empty: [],
	// Version 1's tasks are version 2's with no coordinator.
	migrate: (old) => old as Task[],
});
const SettingsValue = tasksPlugin.thingValue(TasksKind, "settings", {
	version: 1,
	schema: Settings,
	empty: { roots: ["~"], folder: "~/tasks", bookmark: "task/{task}" },
});
/** The project the tasks' sessions live in (`""`: not made yet). */
const ProjectValue = tasksPlugin.thingValue(TasksKind, "project", { version: 1, schema: str(), empty: "" });

/** One change at a time: two could take one name, or finish a task that is getting a repository. */
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(change: () => Promise<T>): Promise<T> {
	const next = queue.then(change, change);
	queue = next.catch(() => undefined);
	return next;
}

export default defineFacet((host, self) => {
	let backends: () => readonly VcsBackend[] = () => [];
	contribute(host, tasksPlugin.id("backends"), (part) => {
		const all = part.registry(VcsBackends);
		backends = () => [...all.value.values()].map((item) => item.value);
	});
	vcsBackend(
		self,
		taskBackend(() => backends()),
	);
	serveRequestTypes(self, [AddRequest, FinishRequest, StartRequest, StartWorkersRequest]);
	host.serve(MergedWorkSources, { compose: (table) => table.flatMap(({ value }) => value) });

	thingServer(host, TasksKind, {
		values: [TasksValue, SettingsValue, ProjectValue],
		implement: ({ thing, caller, self }) => {
			const tasks = TasksValue.at(self, thing);
			const settings = SettingsValue.at(self, thing);
			const project = ProjectValue.at(self, thing);
			const machines = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);
			const mergedWork = self.registry(MergedWorkSources);

			/** Runs `change` to its end as the server, whether or not the page that asked is still there. */
			const whole = <T>(change: (ctx: ServerCtx) => Promise<T>): Promise<T> =>
				queued(() => runtime.value.host.root(change, BACKGROUND_CONTEXT));

			const deviceOf = async (ctx: ServerCtx): Promise<{ machine: MachineId; env: ExecutionEnv }> => {
				const things = await ctx.get(Things, {});
				const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
				const at = await reachMachine(things, machines.value, await things.pi({}, ctx), machine, ctx);
				if (at === undefined) throw refused("this device can't be reached");
				return { machine, env: at.env };
			};
			/** What has landed of `repo` by ways jj can't see; a source that fails adds nothing. */
			const landedOf = async (env: ExecutionEnv, repo: TaskRepo, ctx: ServerCtx): Promise<string[]> => {
				const heads = await Promise.all(
					mergedWork.value.map((source) =>
						source.heads(env, repo, ctx).catch(() => {
							ctx.abortSignal?.throwIfAborted();
							return [];
						}),
					),
				);
				return heads.flat();
			};
			const taskOf = (session: SessionId): Task => {
				const task = tasks.value.value.find((each) => each.session === session);
				if (task === undefined) throw refused("this session has no task");
				return task;
			};
			const noWorkers = (session: SessionId): void => {
				const names = tasks.value.value.flatMap((task) => (task.coordinator === session ? [task.name] : []));
				if (names.length > 0) throw refused(`Finish its workers first: ${names.join(", ")}`);
			};
			const ownSession = (): SessionId => {
				if (caller.kind !== "agent") throw forbidden("tasks: only a session's agents have a task of their own");
				return caller.session;
			};

			/** The clones at `sources`, named beside `before`: each must be one the settings' roots hold. */
			const pick = async (
				env: ExecutionEnv,
				slug: string,
				sources: readonly string[],
				before: readonly TaskRepo[],
				ctx: ServerCtx,
			): Promise<TaskRepo[]> => {
				const { roots, folder, bookmark } = settings.value.value;
				const found = await findRepos(env, roots, await fullPath(env, folder, ctx), ctx);
				const picked: TaskRepo[] = [];
				for (const source of new Set(sources)) {
					if (!found.some(({ path }) => path === source))
						throw refused(`${source} is no repository tasks can use`);
					const all = [...before, ...picked];
					if (all.some((repo) => repo.source === source)) throw refused(`${source} is in the task already`);
					const name = folderName(
						source,
						all.map((repo) => repo.name),
					);
					picked.push({ name, source, bookmark: bookmark.replaceAll("{task}", slug) });
				}
				return picked;
			};
			/** Adds `repos` to `folder`, all of them or none, and writes them in its marker after `before`. */
			const addAll = async (
				env: ExecutionEnv,
				{ slug, name, folder, coordinator }: Pick<Task, "slug" | "name" | "folder" | "coordinator">,
				before: readonly TaskRepo[],
				repos: readonly TaskRepo[],
				ctx: ServerCtx,
				bases: ReadonlyMap<string, string> = new Map(),
			): Promise<void> => {
				const made = await Promise.allSettled(
					repos.map((repo) => addRepo(env, folder, slug, repo, ctx, bases.get(repo.source))),
				);
				const failed = made.find((each) => each.status === "rejected");
				const undo = async () => {
					for (const [index, repo] of repos.entries()) {
						if (made[index]?.status === "fulfilled") {
							await undoRepo(env, folder, slug, repo, ctx).catch(() => undefined);
						}
					}
				};
				if (failed !== undefined) {
					await undo();
					throw failed.reason;
				}
				const text = markerText({
					task: name,
					repos: [...before, ...repos],
					...(coordinator === undefined ? {} : { coordinator }),
				});
				const wrote = await env.writeFile(`${folder}/${MARKER}`, text, ctx);
				if (!wrote.ok) {
					await undo();
					throw refused(`${folder}/${MARKER}: ${wrote.error.message}`);
				}
			};
			/** The Tasks project, made for `person` when there is none (or it was archived or deleted). */
			const placeFor = async (
				person: PersonId,
				folder: string,
				machine: MachineId,
				ctx: ServerCtx,
			): Promise<WorkspaceId> => {
				const things = await ctx.get(Things, {});
				const known = project.value.value as WorkspaceId;
				if (known !== "") {
					const [row] = await things.archivedOf({ workspaces: [known] }, ctx);
					if (row !== undefined && !row.archived) return known;
				}
				const { workspace } = await makeWorkspace(
					things,
					Project,
					{
						workspace: await things.pi({}, ctx),
						name: "Tasks",
						input: { folder, machine },
						by: { kind: "person", person },
					},
					ctx,
				);
				await project.update(() => workspace, ctx);
				return workspace;
			};
			const reportOf = async (env: ExecutionEnv, task: Task, ctx: ServerCtx): Promise<FinishReport> => {
				const { folder, slug, repos } = task;
				return {
					repos: await Promise.all(
						repos.map(async (repo) => stateOf(env, folder, slug, repo, ctx, await landedOf(env, repo, ctx))),
					),
					others: await othersIn(env, folder, repos, ctx),
				};
			};

			/**
			 * The model of `session`'s agent, for a task in `place` that would have none: no Session defaults name one, and a
			 * session made by code gets no other.
			 */
			const modelWithout = async (
				place: WorkspaceId,
				session: SessionId,
				ctx: ServerCtx,
			): Promise<ModelChoice | undefined> => {
				if ((await nearestDefaults(place, ctx)).model !== null) return undefined;
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const { rows } = await until(things.list, (list) => list.rows.length > 0, ctx);
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, rows[0]!)! });
				return (await until(agent.model, () => true, ctx)) ?? undefined;
			};
			/** Makes a task and its session for `person`, and sends it `text` as `author`'s. */
			const startTask = (
				{
					name,
					text,
					sources,
					model,
					worker,
					like,
				}: {
					name: string;
					text: string;
					sources: readonly string[];
					model: ModelChoice | undefined;
					/** An agent asked: its session, whose model the task takes where no default names one. */
					like?: SessionId;
					/** A worker: whose, and whether its checkouts start from that task's commits. */
					worker?: { readonly of: Task; readonly fromIt: boolean };
				},
				person: PersonId,
				author: ServerInput["author"],
			): Promise<{ session: SessionId }> => {
				return whole(async (ctx) => {
					const slug = slugOf(name);
					if (slug === "") throw refused("The name needs a letter or a digit.");
					const { env, machine } = await deviceOf(ctx);
					const root = await fullPath(env, settings.value.value.folder, ctx);
					const folder = `${root}/${slug}`;
					const taken = await env.exists(folder, ctx);
					if (!taken.ok || taken.value) throw refused(`${folder} exists already: choose another name`);
					const repos = await pick(env, slug, sources, [], ctx);
					const coordinator = worker === undefined ? {} : { coordinator: worker.of.session };
					const bases = new Map<string, string>();
					if (worker?.fromIt) {
						for (const { source, name: repo } of worker.of.repos) {
							if (sources.includes(source))
								bases.set(source, await committedHead(env, worker.of.folder, repo, ctx));
						}
						if (bases.size === 0)
							throw refused("None of its repositories is in this task: start from the default.");
					}
					const made = await env.createDir(folder, { recursive: true }, ctx);
					if (!made.ok) throw refused(`${folder}: ${made.error.message}`);
					try {
						await addAll(env, { slug, name, folder, ...coordinator }, [], repos, ctx, bases);
					} catch (error) {
						await env.remove(folder, { recursive: true, force: true }, ctx);
						throw error;
					}
					let session: SessionId;
					try {
						const place = await placeFor(person, root, machine, ctx);
						const chosen = model ?? (like === undefined ? undefined : await modelWithout(place, like, ctx));
						const { workspace } = await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{
								workspace: place,
								name,
								input: {
									location: { kind: "folder", location: { machine, folder } },
									...(chosen === undefined ? {} : { model: chosen }),
								},
								by: { kind: "person", person },
							},
							ctx,
						);
						session = sessionOf(workspace);
						await tasks.update((now) => [...now, { session, name, slug, folder, repos, ...coordinator }], ctx);
					} catch (error) {
						for (const repo of repos) await undoRepo(env, folder, slug, repo, ctx).catch(() => undefined);
						await env.remove(folder, { recursive: true, force: true }, ctx);
						throw error;
					}
					if (text.trim() !== "") {
						const control = await ctx.get(SessionControl, { session });
						await control.send({ text, author, requestId: `tasks:${session}` }, ctx);
					}
					return { session };
				});
			};

			/** Finishes `session`'s task: refused while anything is left that `accepted` doesn't name. */
			const finishTask = (session: SessionId, accepted: readonly string[]): Promise<void> =>
				whole(async (ctx) => {
					const task = taskOf(session);
					noWorkers(session);
					const { env } = await deviceOf(ctx);
					const check = async () => {
						const left = leftBy(await reportOf(env, task, ctx)).filter((each) => !accepted.includes(each));
						if (left.length > 0) throw refused(`There is work left that you haven't seen: ${left.join(", ")}`);
					};
					await check();
					// The agent could add work while its folder goes. A session archived or deleted by hand has none.
					await ctx
						.get(SessionControl, { session })
						.then((control) => control.stop({}, ctx))
						.catch(() => undefined);
					await check();
					for (const repo of task.repos) {
						await finishRepo(env, task.folder, task.slug, repo, ctx, await landedOf(env, repo, ctx));
						// A finish that fails here goes on with the rest the next time.
						await tasks.update(
							(now) =>
								now.map((each) =>
									each.session === session
										? { ...each, repos: each.repos.filter(({ name }) => name !== repo.name) }
										: each,
								),
							ctx,
						);
					}
					const removed = await env.remove(task.folder, { recursive: true, force: true }, ctx);
					if (!removed.ok) throw refused(`${task.folder} couldn't be removed: ${removed.error.message}`);
					await tasks.update((now) => now.filter((each) => each.session !== session), ctx);
					await archive(session, ctx);
				});
			/** The person who said yes to the calling agents' `request`, one of type `Type`: each yes counts once. */
			const allowed = async (
				Type: { readonly name: string },
				request: RequestId,
				asking: ServerCtx,
			): Promise<PersonId> => {
				// Read as the calling agents: they reach their own session's requests alone.
				const requests = await asking.get(SessionRequests, { session: ownSession() });
				if ((await requests.read({ request }, asking)).type !== Type.name) throw notAllowed();
				return runtime.value.host.root((ctx) => allowedBy(request, ctx), BACKGROUND_CONTEXT);
			};

			return {
				tasks: () => tasks.value,
				settings: () => settings.value,
				configure: async (next, ctx) => {
					await settings.update(() => next, ctx);
					return null;
				},
				repos: async (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const { env } = await deviceOf(root);
						const { roots, folder } = settings.value.value;
						return findRepos(env, roots, await fullPath(env, folder, root), root);
					}, ctx),

				place: async (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						const known = project.value.value as WorkspaceId;
						if (known !== "") {
							const [row] = await things.archivedOf({ workspaces: [known] }, root);
							if (row !== undefined && !row.archived) return known;
						}
						return things.pi({}, root);
					}, ctx),
				create: async ({ name, prompt, sources, model }, { principal }) => {
					// The signed-in person whose call this is.
					if (principal?.kind !== "person") throw forbidden("tasks: only a person starts a task without asking");
					const { person, name: called } = principal;
					const author = { kind: "person", person, name: called } as const;
					return startTask({ name, text: prompt, sources, model }, person, author);
				},
				start: async ({ request, task: { name, prompt, sources, model } }, asking) => {
					const session = ownSession();
					const person = await allowed(StartRequest, request as RequestId, asking);
					const asker = await runtime.value.host.root(
						async (ctx) => (await ctx.get(Workspace, { workspace: session })).info.value.name,
						BACKGROUND_CONTEXT,
					);
					// The words are an agent's: the new agent reads them as such, and that a person let them through.
					const text = `A person read this prompt and allowed this task to start with it.\n\n${prompt}`;
					const author = { kind: "agent", session, name: asker } as const;
					return startTask({ name, text, sources, model, like: session }, person, author);
				},

				report: async ({ session }) =>
					whole(async (ctx) => reportOf((await deviceOf(ctx)).env, taskOf(session), ctx)),

				finish: async ({ session, accepted }) => {
					await finishTask(session, accepted);
					return null;
				},

				mine: async () => {
					const session = ownSession();
					return tasks.value.value.filter((task) => task.session === session);
				},
				mineLeft: async () => {
					const session = ownSession();
					noWorkers(session);
					return whole(async (ctx) => reportOf((await deviceOf(ctx)).env, taskOf(session), ctx));
				},
				finishMine: async ({ request, accepted }, asking) => {
					const session = ownSession();
					taskOf(session);
					await allowed(FinishRequest, request as RequestId, asking);
					// Not awaited: the call is part of the answer it waits for.
					void runtime.value.host
						.root(async (ctx) => {
							await answerEnded(session, ctx);
							try {
								await finishTask(session, accepted);
							} catch (error) {
								const why = error instanceof Error ? error.message : String(error);
								await (await ctx.get(SessionControl, { session })).send(
									{
										text: `This task couldn't be finished, and is still here: ${why}`,
										author: { kind: "plugin", plugin: tasksPlugin.name, name: "Tasks" },
										requestId: `tasks:unfinished:${request}`,
									},
									ctx,
								);
							}
						}, BACKGROUND_CONTEXT)
						.catch((error: unknown) => console.error("tasks: finishing failed", error));
					return null;
				},
				...workerMethods({
					tasks: () => tasks.value.value,
					change: (to) => runtime.value.host.root((root) => tasks.update(to, root), BACKGROUND_CONTEXT),
					caller: ownSession,
					allowed: (request, asking) => allowed(StartWorkersRequest, request, asking),
					start: startTask,
					server: (run) => runtime.value.host.root(run, BACKGROUND_CONTEXT),
					taken: (slug, sources) =>
						whole(async (ctx) => {
							const { env } = await deviceOf(ctx);
							const { folder, bookmark } = settings.value.value;
							const path = `${await fullPath(env, folder, ctx)}/${slug}`;
							const exists = await env.exists(path, ctx);
							if (!exists.ok || exists.value) return `${path} exists already`;
							for (const source of sources) {
								const mark = bookmark.replaceAll("{task}", slug);
								if (await namedIn(env, source, slug, mark, ctx))
									return `${source} has a workspace or a bookmark for ${slug} already`;
							}
							return undefined;
						}),
				}),
				add: async ({ sources }) => {
					const session = ownSession();
					return whole(async (ctx) => {
						const task = taskOf(session);
						const { env } = await deviceOf(ctx);
						const repos = await pick(env, task.slug, sources, task.repos, ctx);
						await addAll(env, task, task.repos, repos, ctx);
						const next = { ...task, repos: [...task.repos, ...repos] };
						await tasks.update((now) => now.map((each) => (each.session === session ? next : each)), ctx);
						return next;
					});
				},
			};
		},
	});

	host.serve(
		TasksHome,
		(_params, _principal, _admitted, self) => ({ thing: self.get(OneThing, { kind: TasksKind.name }).thing }),
		{ admit: admitOwner },
	);
});

/** The yeses acted on: each counts once. */
const used = new Set<RequestId>();

const notAllowed = () => forbidden("tasks: a person has to allow this first");

/** Who said yes to `request`; refused without a yes, or for one acted on already. */
async function allowedBy(request: RequestId, ctx: ServerCtx): Promise<PersonId> {
	const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
	const [answer] = outcome.kind === "resolved" ? outcome.answers : [];
	const yes = answer?.answer as { readonly allow?: unknown } | undefined;
	if (answer === undefined || yes?.allow !== true || used.has(request)) {
		throw notAllowed();
	}
	used.add(request);
	return answer.person;
}

/** Waits until `session`'s agent has said its last words, for a minute at most: finishing then stops it. */
async function answerEnded(session: SessionId, ctx: ServerCtx): Promise<void> {
	const control = await ctx.get(SessionControl, { session });
	for (let second = 0; second < 60; second++) {
		await new Promise((wake) => setTimeout(wake, 1000));
		if ((await control.answer({}, ctx)).state === "idle") return;
	}
}

/** Archives `session` where it is still there: its transcript stays readable by restoring it. */
async function archive(session: SessionId, ctx: ServerCtx): Promise<void> {
	const things = await ctx.get(Things, {});
	const [row] = await things.archivedOf({ workspaces: [session] }, ctx);
	if (row === undefined || row.archived) return;
	const { parent } = (await ctx.get(Workspace, { workspace: session })).info.value;
	if (parent === null) return;
	const above = await ctx.get(Workspace, { workspace: parent });
	await withTicks(above, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
}
