// The ideas on the server: what a person does with them, what an agent may ask, and starting one through the
// `tasks` plugin.

import {
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	defineFacet,
	forbidden,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type RequestId,
	SessionId,
	SessionRequests,
	sessionOf,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	makeWorkspace,
	OneThing,
	RequestOutcomeOf,
	ServerRuntime,
	serveRequestTypes,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { archive } from "../shared/archive.ts";
// The other plugin's contract is imported by path: a folder of this repository can't import another by the package's
// name.
import { TasksKind } from "../tasks/contract.ts";
import { IdeasReview } from "./contract.server.ts";
import { DropRequest, EditRequest, IdeasHome, IdeasKind } from "./contract.ts";
import { promptOf, revealed } from "./own.ts";
import { ideasPlugin } from "./plugin.ts";
import { isProject } from "./shared.ts";
import { IdeasStore, refused, serveStore } from "./store.ts";
import { IdeasSync, serveSync } from "./sync.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

type Asked = {
	readonly idea: string;
	readonly revision: number;
	readonly title?: string;
	readonly prompt?: string;
	readonly repos?: readonly string[];
};

/** The sessions in which a person is telling an agent an idea, newest first. */
const ChatsValue = ideasPlugin.thingValue(IdeasKind, "chats", { version: 1, schema: arr(SessionId), empty: [] });

/** Names a start that the other machine holds an idea for. It is no session's id. */
const START = "start:";

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [EditRequest, DropRequest]);
	host.serve(IdeasReview, (_params, self) => {
		const store = self.get(IdeasStore, {});
		return {
			ideas: (args, ctx) => store.current(args, ctx),
			suggested: (args, ctx) => store.suggested(args, ctx),
			asked: (args, ctx) => store.asked(args, ctx),
			ask: (args, ctx) => store.ask(args, ctx),
			waiting: (args, ctx) => store.waiting(args, ctx),
			suggest: (args, ctx) => store.suggest(args, ctx),
		};
	});
	/** The yeses acted on: each counts once. */
	const used = new Set<RequestId>();
	/** The ideas whose task is being made: a second Start must not make another. */
	const starting = new Set<string>();
	/** The claims that the other machine hasn't heard of: it couldn't be reached. */
	const unheard = new Set<string>();
	serveSync(host, starting);

	thingServer(host, IdeasKind, {
		values: [ChatsValue],
		implement: ({ thing, caller, self }) => {
			const chats = ChatsValue.at(self, thing);
			const store = self.get(IdeasStore, {});
			const sync = self.get(IdeasSync, {});
			/** `work`, which changes an idea: the other machine hears of it soon. */
			const told = async <T>(work: Promise<T>): Promise<T> => {
				const done = await work;
				await sync.soon({}, BACKGROUND_CONTEXT);
				return done;
			};
			const runtime = self.registry(ServerRuntime);
			const open = () => self.liveQuery(store.rows.open, {}, { first: 500 });
			const ended = () => self.liveQuery(store.rows.ended, {}, { first: 100 });
			const waiting = () => self.liveQuery(store.suggestions.waiting, {}, { first: 100 });
			const asked = () => self.liveQuery(store.questions.waiting, {}, { first: 100 });
			const conflicts = () => self.liveQuery(store.conflicts.waiting, {}, { first: 200 });

			const ownSession = (): SessionId => {
				if (caller.kind !== "agent") throw forbidden("ideas: only a session's agents list and record this way");
				return caller.session;
			};
			const person = (ctx: ServerCtx) => {
				const { principal } = ctx;
				if (principal?.kind !== "person") throw forbidden("ideas: only a person does this");
				return principal;
			};
			/** Releases the claims of sessions that are archived or removed. */
			const prune = async (): Promise<void> => {
				const claimants = await store.claimants({}, BACKGROUND_CONTEXT);
				if (claimants.length === 0) return;
				const sessions = await runtime.value.host.root(async (root) => {
					const things = await root.get(Things, {});
					const gone: string[] = [];
					for (const session of claimants) {
						// A start that ended without its task, as when Pi stopped in the middle.
						if (session.startsWith(START)) {
							if (!starting.has(session.slice(START.length))) gone.push(session);
							continue;
						}
						const [row] = await things.archivedOf({ workspaces: [session as SessionId] }, root);
						if (row === undefined || row.archived) gone.push(session);
					}
					return gone;
				}, BACKGROUND_CONTEXT);
				if (sessions.length > 0) await told(store.lapse({ sessions }, BACKGROUND_CONTEXT));
			};
			/**
			 * The `tasks` plugin as the caller may use it: with their own rights, never the server's. A person reaches it
			 * at Pi, a session's agents at their session.
			 */
			const tasksFor = async <Tick extends "manage" | "work">(tick: Tick, ctx: ServerCtx) => {
				const { thing } = await ctx.get(OneThing, { kind: TasksKind.name });
				const found = await ctx.get(TasksKind.contract, {
					workspace: caller.kind === "agent" ? caller.session : PI_WORKSPACE,
					thing: thing.value as never,
				});
				const granted = withTicks(found, tick);
				if (granted === undefined) throw forbidden("ideas: tasks are disabled here");
				return granted;
			};
			/**
			 * The clones an agent means by `named`, each a clone's path or name, or its own task's checkout of one. Left
			 * out: its task's, and `undefined` when it has no task. `own`: what the idea has already, which may not be cloned
			 * here.
			 */
			const clonesOf = async (
				named: readonly string[] | undefined,
				ctx: ServerCtx,
				own: readonly string[] = [],
			): Promise<string[] | undefined> => {
				if (named?.length === 0) return [];
				const tasks = await tasksFor("work", ctx);
				const [task] = await tasks.mine({}, ctx);
				if (named === undefined) return task?.repos.map((repo) => repo.source);
				const found = await tasks.repos({}, ctx);
				return named.map((each) => {
					if (own.includes(each)) return each;
					const checkout = task?.repos.find((repo) =>
						[repo.source, repo.name, `${task.folder}/${repo.name}`].includes(each),
					);
					if (checkout !== undefined) return checkout.source;
					const byPath = found.find(({ path }) => path === each);
					const byName = found.filter(({ name }) => name === each);
					if (byPath !== undefined) return byPath.path;
					if (byName.length === 1) return byName[0]!.path;
					throw refused(
						byName.length === 0
							? `${each} is no repository tasks can use.`
							: `Several repositories are called ${each}: give a path.`,
					);
				});
			};
			/** Refuses clones a person names that `tasks` doesn't know. `own`: what the idea has already. */
			const checkClones = async (
				named: readonly string[],
				ctx: ServerCtx,
				own: readonly string[] = [],
			): Promise<void> => {
				const sources = named.filter((source) => !(isProject(source) && own.includes(source)));
				if (sources.length === 0) return;
				const found = await (await tasksFor("manage", ctx)).repos({}, ctx);
				const missing = sources.find((source) => !found.some(({ path }) => path === source));
				if (missing !== undefined) throw refused(`${missing} is no repository tasks can use.`);
			};
			const sessionName = (session: SessionId, context: Context) =>
				runtime.value.host.root(
					async (root) => (await root.get(Workspace, { workspace: session })).info.value.name,
					context,
				);

			/** Refused without a person's yes to the calling agents' `request` of this `type`, or for one acted on already. */
			const checkAllowed = async (request: RequestId, type: string, asking: ServerCtx): Promise<void> => {
				const notAllowed = () => forbidden("ideas: a person has to allow this first");
				// Read as the calling agents: they reach their own session's requests alone.
				const requests = await asking.get(SessionRequests, { session: ownSession() });
				if ((await requests.read({ request }, asking)).type !== type) throw notAllowed();
				await runtime.value.host.root(async (ctx) => {
					const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
					const [answer] = outcome.kind === "resolved" ? outcome.answers : [];
					const yes = answer?.answer as { readonly allow?: unknown } | undefined;
					if (yes?.allow !== true || used.has(request)) throw notAllowed();
					used.add(request);
				}, BACKGROUND_CONTEXT);
			};
			/** The store's edit, of what an agent asks: its clones by name or path. */
			const reviseAs = async (
				{ prompt, repos, ...args }: Asked,
				{ allowed, dry }: { allowed: boolean; dry: boolean },
				ctx: ServerCtx,
			) => {
				const session = ownSession();
				const now = repos === undefined ? [] : await store.read({ idea: args.idea }, ctx);
				const sources = repos === undefined ? undefined : await clonesOf(repos, ctx, now[0]?.sources);
				const change = {
					...args,
					...(prompt === undefined ? {} : { text: prompt }),
					...(sources === undefined ? {} : { sources }),
				};
				const revised = store.revise({ ...change, session, allowed, dry }, ctx);
				return dry ? revised : told(revised);
			};

			return {
				open: () => self.derive([open()], ([{ rows }]) => [...rows]),
				ended: () => self.derive([ended()], ([{ rows }]) => [...rows]),
				chats: () => chats.value,
				suggestions: () => self.derive([waiting()], ([{ rows }]) => [...rows]),
				questions: () => self.derive([asked()], ([{ rows }]) => [...rows]),
				sync: () => sync.status,
				conflicts: () => self.derive([conflicts()], ([{ rows }]) => [...rows]),

				add: async (draft, ctx) => {
					const { name } = person(ctx);
					await checkClones(draft.sources, ctx);
					return told(store.add({ draft, session: "", by: name }, ctx));
				},
				edit: async ({ idea, revision, ...draft }, ctx) => {
					person(ctx);
					const [now] = await store.read({ idea }, ctx);
					await checkClones(draft.sources, ctx, now?.sources);
					return told(store.edit({ idea, revision, draft }, ctx));
				},
				drop: ({ idea }, ctx) => told(store.end({ idea, as: "dropped" }, ctx)),
				markDone: ({ idea }, ctx) => told(store.end({ idea, as: "done" }, ctx)),
				restore: (args, ctx) => told(store.restore(args, ctx)),
				claim: async ({ idea }, ctx) => {
					const session = ownSession();
					await prune();
					const name = await sessionName(session, ctx);
					// Its task is being made: the claim would be lost, and two would work on it.
					if (starting.has(idea)) throw refused("This idea is starting already.");
					const asked = await sync.take({ idea, session, name, release: false }, BACKGROUND_CONTEXT);
					await told(store.claim({ idea, session, name }, BACKGROUND_CONTEXT));
					if (asked === "unanswered") unheard.add(idea);
					else unheard.delete(idea);
					return null;
				},
				unclaim: ({ idea }, ctx) => {
					if (caller.kind !== "agent") person(ctx);
					const session = caller.kind === "agent" ? caller.session : "";
					return told(store.unclaim({ idea, session }, BACKGROUND_CONTEXT));
				},
				prune: async () => {
					await prune();
					return null;
				},
				accept: (args, ctx) => told(store.accept(args, ctx)),
				decline: (args, ctx) => store.decline(args, ctx),
				answer: (args, ctx) => store.answer(args, ctx),
				leaveRough: (args, ctx) => store.leaveRough(args, ctx),

				wouldShare: (args, ctx) => {
					person(ctx);
					return sync.would(args, BACKGROUND_CONTEXT);
				},
				share: (args, ctx) => {
					person(ctx);
					return sync.share(args, BACKGROUND_CONTEXT);
				},
				letIn: (_args, ctx) => {
					person(ctx);
					return sync.letIn({}, BACKGROUND_CONTEXT);
				},
				connect: (args, ctx) => {
					person(ctx);
					return sync.connect(args, BACKGROUND_CONTEXT);
				},
				disconnect: (_args, ctx) => {
					person(ctx);
					return sync.disconnect({}, BACKGROUND_CONTEXT);
				},
				syncNow: () => sync.now({}, BACKGROUND_CONTEXT),
				tick: (args, ctx) => {
					person(ctx);
					return told(store.tick(args, ctx));
				},
				settle: async ({ idea, revision, title, text, sources, theirs }, ctx) => {
					person(ctx);
					const named = [...new Set(await sync.here({ repos: sources }, BACKGROUND_CONTEXT))];
					const [now] = await store.read({ idea }, ctx);
					await checkClones(named, ctx, [...(now?.sources ?? []), ...theirs.repos]);
					const side = sync.status.value.side === "main" ? "main" : "other";
					const draft = { title, text, sources: named };
					return told(store.settle({ side, idea, revision, draft, theirs }, ctx));
				},
				unconfirmed: async ({ idea }) => {
					ownSession();
					return unheard.has(idea);
				},

				start: async ({ idea, revision, anyway = false }, ctx) => {
					const principal = person(ctx);
					if (starting.has(idea)) throw refused("This idea is starting already.");
					starting.add(idea);
					// Still as this person, but to its end: a phone that locks while the task is made must not leave the idea
					// on the list, with its task there already.
					const make = async (held: ServerCtx) => {
						await prune();
						const [found] = await store.read({ idea }, BACKGROUND_CONTEXT);
						if (found?.state !== "open") throw refused("This idea isn't open any more.");
						if (found.revision !== revision) throw refused("This idea changed since you opened it.");
						if (found.claim !== "") {
							throw refused(`${found.claimedBy} claimed this idea: release it before you start it.`);
						}
						const { title: name, sources } = found;
						const away = sources.find(isProject);
						if (away !== undefined) throw refused(`${away} isn't cloned on this machine.`);
						const tasks = await tasksFor("manage", held);
						const lent = { idea, session: `${START}${idea}`, name: "A task that is starting" };
						const asked = await sync.take({ ...lent, release: false }, BACKGROUND_CONTEXT);
						if (asked === "unanswered" && !anyway) {
							throw refused("The other machine gave no answer, and may have started this idea.");
						}
						try {
							// What the other machine said meanwhile is what the person has to have read.
							const [now] = await store.read({ idea }, BACKGROUND_CONTEXT);
							if (now?.state !== "open" || now.revision !== revision) {
								throw refused("This idea changed since you opened it.");
							}
							if (await store.conflicted({ idea }, BACKGROUND_CONTEXT)) {
								throw refused("This idea has two versions: choose one first.");
							}
							const { session } = await tasks.create({ name, prompt: promptOf(found), sources }, held);
							await told(store.started({ idea, revision, task: session }, BACKGROUND_CONTEXT));
							return { session };
						} catch (error) {
							if (asked === "lent") {
								await sync.take({ ...lent, release: true }, BACKGROUND_CONTEXT).catch(() => undefined);
							}
							throw error;
						}
					};
					return runtime.value.host
						.root(make, BACKGROUND_CONTEXT, { principal })
						.finally(() => starting.delete(idea));
				},

				chat: async ({ model }, ctx) => {
					const { person: by } = person(ctx);
					// Beside the tasks' sessions.
					const workspace = await (await tasksFor("manage", ctx)).place({}, ctx);
					return runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						const made = await makeWorkspace(
							things,
							SessionWorkspace,
							{
								workspace,
								name: "New idea",
								input: { ...(model === undefined ? {} : { model }), nameFromFirstMessage: true },
								by: { kind: "person", person: by },
							},
							root,
						);
						const session = sessionOf(made.workspace);
						// Those archived or deleted by hand since then leave the list here.
						const kept = new Set<string>();
						for (const each of chats.value.value) {
							const [row] = await things.archivedOf({ workspaces: [each] }, root);
							if (row !== undefined && !row.archived) kept.add(each);
						}
						await chats.update((now) => [session, ...now.filter((each) => kept.has(each))], root);
						return { session };
					}, BACKGROUND_CONTEXT);
				},
				endChat: async ({ session }, ctx) => {
					person(ctx);
					// Any other session is none of this plugin's.
					if (!chats.value.value.includes(session)) return null;
					await runtime.value.host.root(async (root) => {
						await archive(session, root);
						await chats.update((now) => now.filter((each) => each !== session), root);
					}, BACKGROUND_CONTEXT);
					return null;
				},
				chatting: async () => chats.value.value.includes(ownSession()),

				list: async ({ repos }, ctx) => {
					ownSession();
					const wanted = await clonesOf(repos, ctx);
					if (wanted === undefined) throw refused("Say which repos: this session isn't in a task.");
					await prune();
					const fits = (sources: readonly string[]) =>
						wanted.length === 0 ? sources.length === 0 : sources.some((source) => wanted.includes(source));
					return (await store.known({}, BACKGROUND_CONTEXT))
						.filter(({ sources }) => fits(sources))
						.map(({ idea, title, sources, state, claim, claimedBy }) => ({
							idea,
							title: revealed(title),
							repos: sources,
							state: state === "dropped" ? ("dropped" as const) : ("open" as const),
							claim,
							claimedBy: revealed(claimedBy),
						}));
				},
				record: async ({ title, prompt, repos }, ctx) => {
					const session = ownSession();
					const sources = (await clonesOf(repos, ctx)) ?? [];
					const by = await sessionName(session, ctx);
					const { idea } = await told(store.add({ draft: { title, text: prompt, sources }, session, by }, ctx));
					return { idea, title: title.trim() };
				},
				read: async ({ idea }) => {
					const session = ownSession();
					await prune();
					const [found] = await store.read({ idea }, BACKGROUND_CONTEXT);
					if (found === undefined) throw refused("This idea is gone.");
					const { title, text, sources, state, revision, claim } = found;
					const asks = found.session !== session || (await store.edited({ idea }, BACKGROUND_CONTEXT));
					const claimedBy = revealed(found.claimedBy);
					const prompt = revealed(text);
					return { idea, title: revealed(title), prompt, repos: sources, state, revision, asks, claim, claimedBy };
				},
				preview: async (args, ctx) => {
					const { asks, before, after } = await reviseAs(args, { allowed: false, dry: true }, ctx);
					return { asks, input: { idea: args.idea, revision: args.revision, before, after } };
				},
				revise: async ({ request, ...args }, ctx) => {
					if (request !== undefined) await checkAllowed(request as RequestId, EditRequest.name, ctx);
					const { after } = await reviseAs(args, { allowed: request !== undefined, dry: false }, ctx);
					return { title: after.title };
				},
				previewDrop: async ({ ideas, as, why }) => {
					ownSession();
					const found = [];
					for (const id of new Set(ideas)) {
						const [each] = await store.read({ idea: id }, BACKGROUND_CONTEXT);
						if (each === undefined) throw refused("This idea is gone.");
						const { idea, revision, title, text, sources, state } = each;
						if (state !== "open") {
							throw refused(
								`${JSON.stringify(revealed(title))} is ${state} already: only an open idea can be ended.`,
							);
						}
						found.push({ idea, revision, title, text, sources });
					}
					return { as, why, ideas: found };
				},
				dropAllowed: async ({ request, as, ideas }, ctx) => {
					await checkAllowed(request as RequestId, DropRequest.name, ctx);
					await told(store.endAll({ as, ideas }, BACKGROUND_CONTEXT));
					return null;
				},
			};
		},
	});

	host.serve(
		IdeasHome,
		(_params, _principal, _admitted, self) => ({ thing: self.get(OneThing, { kind: IdeasKind.name }).thing }),
		{ admit: admitOwner },
	);
});
