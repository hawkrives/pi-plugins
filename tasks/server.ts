// The tasks on the server: their record, what makes and finishes them on this device, and the Changes tab's backend for
// their folders. A task's session lives in a project named Tasks, made at the first task.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	contribute,
	defineFacet,
	forbidden,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequests,
	sessionOf,
	str,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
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
import { type VcsBackend, VcsBackends, vcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import { type ServerInput, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { taskBackend } from "./backend.ts";
import {
	AddRequest,
	type FinishReport,
	leftBy,
	Settings,
	StartRequest,
	Task,
	type TaskRepo,
	TasksHome,
	TasksKind,
} from "./contract.ts";
import { MARKER, markerText } from "./marker.ts";
import { tasksPlugin } from "./plugin.ts";
import { findRepos, folderName, fullPath, slugOf } from "./repos.ts";
import { refused } from "./run.ts";
import { addRepo, finishRepo, othersIn, stateOf, undoRepo } from "./work.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const TasksValue = tasksPlugin.thingValue(TasksKind, "list", { version: 1, schema: arr(Task), empty: [] });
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
	serveRequestTypes(self, [AddRequest, StartRequest]);

	thingServer(host, TasksKind, {
		values: [TasksValue, SettingsValue, ProjectValue],
		implement: ({ thing, caller, self }) => {
			const tasks = TasksValue.at(self, thing);
			const settings = SettingsValue.at(self, thing);
			const project = ProjectValue.at(self, thing);
			const machines = self.registry(MachineConnections);
			const runtime = self.registry(ServerRuntime);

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
			const taskOf = (session: SessionId): Task => {
				const task = tasks.value.value.find((each) => each.session === session);
				if (task === undefined) throw refused("this session has no task");
				return task;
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
				{ slug, name, folder }: Pick<Task, "slug" | "name" | "folder">,
				before: readonly TaskRepo[],
				repos: readonly TaskRepo[],
				ctx: ServerCtx,
			): Promise<void> => {
				const made = await Promise.allSettled(repos.map((repo) => addRepo(env, folder, slug, repo, ctx)));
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
				const text = markerText({ task: name, repos: [...before, ...repos] });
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
					repos: await Promise.all(repos.map((repo) => stateOf(env, folder, slug, repo, ctx))),
					others: await othersIn(env, folder, repos, ctx),
				};
			};

			/** Makes a task and its session for `person`, and sends it `text` as `author`'s. */
			const startTask = (
				{ name, text, sources }: { name: string; text: string; sources: readonly string[] },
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
					const made = await env.createDir(folder, { recursive: true }, ctx);
					if (!made.ok) throw refused(`${folder}: ${made.error.message}`);
					try {
						await addAll(env, { slug, name, folder }, [], repos, ctx);
					} catch (error) {
						await env.remove(folder, { recursive: true, force: true }, ctx);
						throw error;
					}
					let session: SessionId;
					try {
						const place = await placeFor(person, root, machine, ctx);
						const { workspace } = await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{
								workspace: place,
								name,
								input: { location: { kind: "folder", location: { machine, folder } } },
								by: { kind: "person", person },
							},
							ctx,
						);
						session = sessionOf(workspace);
						await tasks.update((now) => [...now, { session, name, slug, folder, repos }], ctx);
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

				create: async ({ name, prompt, sources }, { principal }) => {
					// The signed-in person whose call this is.
					if (principal?.kind !== "person") throw forbidden("tasks: only a person starts a task without asking");
					const { person, name: called } = principal;
					return startTask({ name, text: prompt, sources }, person, { kind: "person", person, name: called });
				},
				start: async ({ request, task: { name, prompt, sources } }, asking) => {
					const session = ownSession();
					const approval = request as RequestId;
					// Read as the calling agents: they reach their own session's requests alone.
					const { type } = await (await asking.get(SessionRequests, { session })).read(
						{ request: approval },
						asking,
					);
					if (type !== StartRequest.name) throw notAllowed();
					const { person, asker } = await runtime.value.host.root(
						async (ctx) => ({
							person: await allowedBy(approval, ctx),
							asker: (await ctx.get(Workspace, { workspace: session })).info.value.name,
						}),
						BACKGROUND_CONTEXT,
					);
					// The words are an agent's: the new agent reads them as such, and that a person let them through.
					const text = `A person read this prompt and allowed this task to start with it.\n\n${prompt}`;
					return startTask({ name, text, sources }, person, { kind: "agent", session, name: asker });
				},

				report: async ({ session }) =>
					whole(async (ctx) => reportOf((await deviceOf(ctx)).env, taskOf(session), ctx)),

				finish: async ({ session, accepted }) => {
					await whole(async (ctx) => {
						const task = taskOf(session);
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
							await finishRepo(env, task.folder, task.slug, repo, ctx);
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
					return null;
				},

				mine: async () => {
					const session = ownSession();
					return tasks.value.value.filter((task) => task.session === session);
				},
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

/** The yeses that started a task: each starts one. */
const used = new Set<RequestId>();

const notAllowed = () => forbidden("tasks: a person has to allow this task first");

/** Who said yes to `request`; refused without a yes, or for one that started a task already. */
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
