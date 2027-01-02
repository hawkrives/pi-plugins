// The reader on the server, the only guard of what an agent reads: Pi lets a plugin's server code read every session.
// An agent reads a session its role there already lets it read, or one a person who may read it allowed it to.

import {
	type Admission,
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequests,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	callerOfPrincipal,
	OneThing,
	RequestOutcomeOf,
	ServerRuntime,
	SessionAccess,
	serveRequestTypes,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentConversation, AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
// The other plugin's contract is imported by path: a folder of this repository can't import another by the package's
// name.
import { revealed } from "../shared/revealed.ts";
import { TasksKind } from "../tasks/contract.ts";
import { type Lasts, type Read, type ReadAnswer, ReaderKind, ReadRequest, SessionReads } from "./contract.ts";
import { sessionReaderPlugin } from "./plugin.ts";
import { ReaderStore, serveStore } from "./store.ts";
import { shown } from "./transcript.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const PAGE = 50;
/** As far back as an open request is looked for. */
const RECENT = 100;
const LASTS: Record<Lasts, number> = { hour: 3_600_000, day: 86_400_000, ended: 0 };

const live = ({ ended, until }: { ended: boolean; until: number }) => !ended && (until === 0 || until > Date.now());

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [ReadRequest]);
	contribute(host, sessionReaderPlugin.id("forget"), (part) => {
		const store = part.get(ReaderStore, {});
		part.contribute(SessionRemoved, async (session, ctx) => void (await store.forget({ session }, ctx)));
	});

	thingServer(host, ReaderKind, {
		implement: ({ self }) => {
			const store = self.get(ReaderStore, {});
			const runtime = self.registry(ServerRuntime);
			const asServer = <T>(work: (ctx: ServerCtx) => Promise<T>) =>
				runtime.value.host.root(work, BACKGROUND_CONTEXT);

			/** The calling agents and their session, which is refused while its task has a user of its own. */
			const asking = async (ctx: ServerCtx) => {
				const principal = ctx.principal!;
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "agent") throw forbidden("session-reader: for agents");
				await asServer(async (root) => {
					const seeded = (await root.get(OneThing, { kind: TasksKind.name })).thing;
					const thing = await until(seeded, (id) => id !== "", root);
					const found = await root.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
					const tasks = await until(withTicks(found, "manage")!.tasks, () => true, root);
					if (tasks.some((task) => task.session === caller.session && task.machine !== undefined)) {
						throw forbidden("session-reader: a task with a user of its own reads no other session");
					}
				});
				return { principal, session: caller.session };
			};

			/** What `who` may do with `session`'s agent; `null`: nothing, or it is no session. */
			const accessOf = async (session: SessionId, who: PiRoamPrincipal, ctx: ServerCtx) => {
				const held = await ctx.get(SessionAccess, { session, callerKey: callerKey(who) });
				return until(held.answer, () => true, ctx);
			};
			const mayRead = async (session: SessionId, who: PiRoamPrincipal, ctx: ServerCtx) =>
				(await accessOf(session, who, ctx))?.ticks.includes("read") === true;

			/** `target`'s name and agent thing, as one of the sessions an agent of `session` can ask to read. */
			const found = async (session: SessionId, target: SessionId, ctx: ServerCtx) => {
				if (target === session) throw invalid("args", "session-reader: that is your own session");
				const access = await accessOf(target, { kind: "server" }, ctx);
				if (access === null) throw invalid("args", "session-reader: there is no such session");
				const place = await ctx.get(Workspace, { workspace: target });
				return { agentThing: access.agentThing, name: revealed(place.info.value.name) };
			};

			const yesOf = async (session: SessionId, target: SessionId, ctx: ServerCtx) => {
				const [yes] = await store.get({ session, target }, ctx);
				return yes !== undefined && live(yes);
			};

			/** A page of `target`'s main agent's conversation, and what it does now. */
			const transcript = async (
				target: SessionId,
				{ agentThing, name }: { agentThing: string; name: string },
				after: number | undefined,
				ctx: ServerCtx,
			): Promise<Read> => {
				const agent = await ctx.get(AgentKind.contract, { workspace: target, thing: agentThing as never });
				const main = await until(withTicks(agent, "read")!.main, () => true, ctx);
				const empty = { name, state: "idle" as const, items: [], last: after ?? 0, more: false };
				if (main === null) return empty;
				const held = await ctx.get(AgentConversation, { session: target, conversation: main });
				const conversation = withTicks(held, "read")!;
				const recent = await conversation.entries({ limit: RECENT }, ctx);
				const page = await conversation.entries(
					after === undefined
						? { limit: PAGE }
						: { minEntry: (after + 1) as never, order: "ascending", limit: PAGE },
					ctx,
				);
				const entries = page.items as EntryRecord[];
				return {
					name,
					state: await stateOf(target, recent.items as EntryRecord[], ctx),
					items: entries.flatMap(shown),
					last: entries.at(-1)?.id ?? after ?? 0,
					more: after !== undefined && page.more,
				};
			};
			const stateOf = async (target: SessionId, recent: EntryRecord[], ctx: ServerCtx) => {
				for (const entry of recent) {
					if (entry.kind !== "pi.things.request") continue;
					const { request } = entry.data as { request: RequestId };
					const held = await ctx.get(RequestOutcomeOf, { request });
					if ((await until(held.outcome, () => true, ctx)).kind === "open") return "waiting";
				}
				return (await (await ctx.get(SessionControl, { session: target })).answer({}, ctx)).state;
			};

			return {
				check: async ({ session: target }, ctx) => {
					const { principal, session } = await asking(ctx);
					return asServer(async (root) => {
						const { name } = await found(session, target, root);
						const allowed = (await mayRead(target, principal, root)) || (await yesOf(session, target, root));
						return { allowed, name };
					});
				},
				allow: async ({ request }, ctx) => {
					const { session } = await asking(ctx);
					// Read as the calling agents: they reach their own session's requests alone.
					const requests = await ctx.get(SessionRequests, { session });
					if ((await requests.read({ request: request as RequestId }, ctx)).type !== ReadRequest.name) {
						throw forbidden("session-reader: a person has to allow this first");
					}
					await asServer(async (root) => {
						const held = await root.get(RequestOutcomeOf, { request: request as RequestId });
						const outcome = await until(held.outcome, () => true, root);
						if (outcome.kind !== "resolved") throw forbidden("session-reader: a person has to allow this first");
						const [given] = outcome.answers;
						const answer = given?.answer as ReadAnswer | undefined;
						if (given === undefined || answer?.allow !== true) {
							throw forbidden("session-reader: a person has to allow this first");
						}
						const { session: target } = answer;
						const { name } = await found(session, target, root);
						const by = given.name ?? "";
						const person = { kind: "person", person: given.person, name: by } as PiRoamPrincipal;
						if (!(await mayRead(target, person, root))) {
							throw forbidden(`session-reader: ${by} may not read that session, so can't let you`);
						}
						const lasts = LASTS[answer.lasts ?? "hour"];
						const end = lasts === 0 ? 0 : outcome.at + lasts;
						await store.keep(
							{ session, target, name, by, request, until: end, ended: false, at: outcome.at },
							root,
						);
					});
					return null;
				},
				read: async ({ session: target, after }, ctx) => {
					const { principal, session } = await asking(ctx);
					return asServer(async (root) => {
						const place = await found(session, target, root);
						if (!(await mayRead(target, principal, root)) && !(await yesOf(session, target, root))) {
							throw forbidden("session-reader: a person has to allow this first");
						}
						return transcript(target, place, after, root);
					});
				},
			};
		},
	});

	host.serve(
		SessionReads,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(ReaderStore, {});
			return {
				grants: self.derive([self.liveQuery(store.yeses.ofSession, { session }, { first: 500 })], ([{ rows }]) =>
					rows
						.filter(live)
						.map(({ target, name, by, until }) => ({ session: target as SessionId, name, by, until })),
				),
				end: async ({ target }, ctx) => {
					await store.end({ session, target }, ctx);
					return null;
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				if (principal.kind !== "person") return constant(NOT_LET_IN);
				const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
				return self.derive([answer], ([given]) => (given === null ? NOT_LET_IN : LET_IN));
			},
		},
	);
});

const LET_IN: Admission<Record<string, never>> = allow({});
const NOT_LET_IN: Admission<never> = deny("session-reader: no access to this session");
