// Dreaming on the server: what the workers copy here, the loop that starts a night when one is due and nothing else is
// busy, the night itself, and the morning's line in the Inbox. A run is claimed in the store before it starts.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	allow,
	arr,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	int,
	invalid,
	nul,
	obj,
	oneOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	type Static,
	sleep,
	str,
	union,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	admitOwner,
	callerKey,
	OneThing,
	OwnerAccess,
	RequestOutcomeOf,
	raiseAsServer,
	ServerRuntime,
	serveRequestTypes,
	Things,
	thingAs,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
// Another plugin's contract is imported by path: a folder of this repository can't import another by the package's name.
import { IdeasReview, type Suggested } from "../ideas/contract.server.ts";
import { type Idea, IdeasKind } from "../ideas/contract.ts";
import { askModel, type Providers, type Usage } from "../shared/model.ts";
import { TasksKind } from "../tasks/contract.ts";
import { clarify, restedIdeas } from "./clarify.ts";
import {
	Board,
	DreamingHome,
	DreamingKind,
	EMPTY_BOARD,
	FIRST_SETTINGS,
	messages,
	NightRecord,
	Preview,
	ReviewRecord,
	ReviewRequest,
	Run,
	Settings,
} from "./contract.ts";
import { Memento } from "./memento.ts";
import { type Ask, isWaiting, type Message, type Proposed, plan, reconciled, submit } from "./night.ts";
import { Feed } from "./own.ts";
import { dreamingPlugin } from "./plugin.ts";
import { type Reader, type Repo, readerOf, readRepo } from "./repos.ts";
import { headsOf, review, unread } from "./review.ts";
import { after, due, lastSlot, type Schedule, TIME, tellTime } from "./schedule.ts";
import { hide } from "./secrets.ts";
import { DreamStore, serveStore } from "./store.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

/** A test's waits are a fraction of the real ones. */
const SCALE = Number(process.env.PI_DREAMING_TIME_SCALE) || 1;
const TICK_MS = Math.max(100, 5000 * SCALE);
const QUIET_MS = 10 * 60_000 * SCALE;
const RETRY_MS = 3_600_000 * SCALE;
const KEEP_QUEUED_MS = 30 * 24 * 3_600_000;
const NIGHTS = 60;
/** An idea started longer ago than this covers nothing new. */
const STARTED_MS = 60 * 24 * 3_600_000;
/** How old an idea is before it is asked about. */
const RESTS_MS = 3 * 24 * 3_600_000 * SCALE;
/** How long the Ideas plugin gets to answer. */
const IDEAS_MS = 30_000;

const LedgerEntry = obj({
	id: str(),
	path: str(),
	kind: oneOf("create", "patch"),
	title: str(),
	intent: str(),
	hash: str(),
	facts: arr(str()),
	status: str(),
	at: int(),
});

/** What the server alone keeps: the schedule, the run under way, every proposal made and the last nights. */
const Memory = obj({
	/** The slot the last scheduled night covered, its failed attempts, and when to try again. */
	slot: int(),
	attempts: int(),
	retryAt: int(),
	/** The run that was claimed and hasn't ended, and the slot it covers (0: asked for by hand). */
	running: Run,
	runningSlot: int(),
	requested: Run,
	ledger: arr(LedgerEntry),
	nights: arr(NightRecord),
	preview: union([Preview, nul()]),
	/** When to tell the person that proposals wait; 0: nothing to tell. */
	tellAt: int(),
	/** The last request raised; `""`: none. */
	request: str(),
	/** The ideas' review: its own schedule, and what it looked at last. */
	reviewing: obj({ slot: int(), attempts: int(), retryAt: int() }),
	looked: arr(obj({ idea: str(), revision: int(), heads: str(), at: int() })),
	/** The ideas that needed no question, each while at that revision. */
	clear: arr(obj({ idea: str(), revision: int() })),
	reviews: arr(ReviewRecord),
	reviewPreview: union([ReviewRecord, nul()]),
});
type Memory = Static<typeof Memory>;

const NO_REVIEWS = {
	reviewing: { slot: 0, attempts: 0, retryAt: 0 },
	looked: [],
	clear: [],
	reviews: [],
	reviewPreview: null,
};

const NO_MEMORY: Memory = {
	slot: 0,
	attempts: 0,
	retryAt: 0,
	running: "",
	runningSlot: 0,
	requested: "",
	ledger: [],
	nights: [],
	preview: null,
	tellAt: 0,
	request: "",
	...NO_REVIEWS,
};

// Version 2: the review of the ideas, off. Version 3: its questions, off.
const SettingsValue = dreamingPlugin.thingValue(DreamingKind, "settings", {
	version: 3,
	schema: Settings,
	empty: FIRST_SETTINGS,
	migrate: (old) => {
		const settings = old as Omit<Settings, "review"> & { readonly review?: Partial<Settings["review"]> };
		return { ...settings, review: { ...FIRST_SETTINGS.review, ...settings.review } };
	},
});
// Version 2: a preview may list the facts it found. Version 3: the reviews of the ideas. Version 4: their questions. Version 5:
// ideas that no longer apply. What was stored still fits.
const MemoryValue = dreamingPlugin.thingValue(DreamingKind, "memory", {
	version: 5,
	schema: Memory,
	empty: NO_MEMORY,
	migrate: (old) => ({ ...NO_REVIEWS, ...(old as Memory) }),
});
const BoardValue = dreamingPlugin.thingValue(DreamingKind, "board", {
	version: 5,
	schema: Board,
	empty: EMPTY_BOARD,
	migrate: (old) => ({ ...EMPTY_BOARD, ...(old as Board) }),
});

/** When a session's agents last worked, as far as this server knows; a restart waits the quiet time anew. */
const activity = { at: Date.now() };
/** One run at a time in this process. */
let inFlight = false;

const why = (error: unknown) => hide(error instanceof Error ? error.message : String(error)).slice(0, 300);
const refused = (words: string) => invalid("args", `dreaming: ${words}`, { message: messages.message("title") });

/** What is wrong with `settings`, if anything. */
function problem(settings: Settings): string | undefined {
	if (!TIME.test(settings.time) || !TIME.test(settings.tellAt)) return "A time is written as HH:MM.";
	for (const url of [settings.mementoUrl, settings.editorUrl]) {
		if (url !== "" && !/^https?:\/\//.test(url)) return "An address starts with http:// or https://.";
	}
	if (settings.tokenFile !== "" && !/^(~?\/)/.test(settings.tokenFile)) return "The token file is a whole path.";
	return undefined;
}

const missing = (settings: Settings) =>
	settings.model === null
		? "Choose a model first."
		: settings.mementoUrl === "" || settings.tokenFile === ""
			? "Give Memento's address and token file first."
			: undefined;

async function mementoOf(settings: Settings): Promise<Memento> {
	const file = settings.tokenFile.replace(/^~\//, `${join(homedir(), "/")}`);
	const token = await readFile(file, "utf8").catch(() => {
		throw new Error("The token file can't be read.");
	});
	return new Memento(settings.mementoUrl, token.trim());
}

const editorOf = (settings: Settings) =>
	`${(settings.editorUrl || new URL(settings.mementoUrl).origin).replace(/\/+$/, "")}/editor/proposals`;

type Found =
	| { readonly kind: "open"; readonly name: string; readonly parent: string }
	| { readonly kind: "archived" | "removed" };

/** The session's name and the workspace it is right in, which Pi tells only of an open one. */
async function sessionOf(session: SessionId, ctx: ServerCtx): Promise<Found> {
	const things = await ctx.get(Things, {});
	const [row] = await things.archivedOf({ workspaces: [session] }, ctx);
	if (row === undefined) return { kind: "removed" };
	if (row.archived) return { kind: "archived" };
	const { info } = await ctx.get(Workspace, { workspace: session });
	return { kind: "open", name: info.value.name, parent: info.value.parent ?? "" };
}

type Stores = {
	readonly settings: ReturnType<typeof SettingsValue.at>;
	readonly memory: ReturnType<typeof MemoryValue.at>;
	readonly board: ReturnType<typeof BoardValue.at>;
};

/** Whether the Ideas plugin keeps any here. */
const hasIdeas = async (ctx: ServerCtx) => (await ctx.get(OneThing, { kind: IdeasKind.name })).thing.value !== "";

async function publish({ memory, board }: Stores, ctx: ServerCtx): Promise<void> {
	const store = await ctx.get(DreamStore, {});
	const queued = await store.count({}, ctx);
	const now = memory.value.value;
	const next: Board = {
		running: now.running,
		requested: now.requested,
		queued,
		// Each proposal as Memento last said it is.
		nights: now.nights.map((night) => ({
			...night,
			proposals: night.proposals.map((proposal) => ({
				...proposal,
				status: now.ledger.find((each) => each.id === proposal.id)?.status ?? proposal.status,
			})),
		})),
		preview: now.preview,
		hasIdeas: await hasIdeas(ctx),
		reviews: now.reviews,
		reviewPreview: now.reviewPreview,
	};
	if (JSON.stringify(next) !== JSON.stringify(board.value.value)) await board.update(() => next, ctx);
}

const change = (stores: Stores, ctx: ServerCtx, next: (memory: Memory) => Partial<Memory>) =>
	stores.memory.update((memory) => ({ ...memory, ...next(memory) }), ctx);

/** Reads the queue and proposes, or with `preview` only says what it would. */
async function run(
	stores: Stores,
	providers: Providers,
	trigger: "night" | "now" | "preview",
	ctx: ServerCtx,
): Promise<boolean> {
	const settings = stores.settings.value.value;
	const preview = trigger === "preview";
	const at = Date.now();
	let usage: Usage = { input: 0, output: 0, cost: 0 };
	let read = 0;
	let facts: string[] = [];
	let dropped: Preview["dropped"] = [];
	let changes: Preview["changes"] = [];
	const sent: Proposed[] = [];
	let error = "";
	try {
		const store = await ctx.get(DreamStore, {});
		await store.drop({ keys: [], session: "", before: at - KEEP_QUEUED_MS }, ctx);
		const lacking = missing(settings);
		if (lacking !== undefined) throw new Error(lacking);
		const queued = await store.queued({}, ctx);

		// Only sessions that are still in a ticked place. An archived one can't have moved since it was noted.
		const names = new Map<string, string>();
		const open: SessionId[] = [];
		for (const session of new Set(queued.map((row) => row.session))) {
			const found = await sessionOf(session as SessionId, ctx);
			const [noted] = found.kind === "archived" ? await store.recall({ session }, ctx) : [];
			const place = found.kind === "open" ? found : noted;
			// Archived and never noted: nothing says where it was, so it waits for its restore.
			if (found.kind === "archived" && place === undefined) continue;
			if (place !== undefined && settings.places.includes(place.parent)) {
				names.set(session, place.name);
				if (found.kind === "open") {
					open.push(session as SessionId);
					await store.remember({ session, name: place.name, parent: place.parent }, ctx);
				}
			} else await store.drop({ keys: [], session, before: 0 }, ctx);
		}
		const waiting: Message[] = queued
			.filter((row) => names.has(row.session))
			.map((row) => ({ ...row, role: row.role as Message["role"], name: names.get(row.session)! }));

		if (waiting.length > 0) {
			const memento = await mementoOf(settings);
			const proposals = await memento.proposals();
			await change(stores, ctx, (memory) => ({
				ledger: reconciled(memory.ledger, proposals).map((each) => ({ ...each, facts: [...each.facts] })),
			}));
			const ask: Ask = (system, input) =>
				askModel(providers, settings.model!, system, input, open, ctx, (spent) => {
					usage = {
						input: usage.input + spent.input,
						output: usage.output + spent.output,
						cost: usage.cost + spent.cost,
					};
				});
			const planned = await plan(
				{ messages: waiting, names, ledger: stores.memory.value.value.ledger, proposals, limit: settings.limit },
				memento,
				ask,
			);
			read = planned.consumed.length;
			facts = [...planned.facts];
			dropped = [...planned.dropped];
			changes = planned.changes.map(({ kind, path, title = "", body, reason, from }) => ({
				kind,
				path,
				title,
				body,
				reason,
				from,
			}));
			if (!preview) {
				await submit(planned.changes, memento, async (entry) => {
					await change(stores, ctx, (memory) => ({
						ledger: [
							...memory.ledger.filter((each) => each.intent !== entry.intent),
							{ ...entry, facts: [...entry.facts] },
						],
					}));
					if (entry.id !== "") sent.push(entry);
				});
				await store.drop({ keys: [...planned.consumed], session: "", before: 0 }, ctx);
			}
		}
	} catch (failure) {
		ctx.abortSignal?.throwIfAborted();
		error = why(failure);
	}

	await change(stores, ctx, (memory) => {
		if (preview) return { preview: { at, error, messages: read, found: facts, changes, dropped, usage } };
		const record: NightRecord = {
			at,
			trigger: trigger === "now" ? "now" : "night",
			outcome: error !== "" ? "failed" : read === 0 ? "nothing" : "done",
			error,
			messages: read,
			facts: facts.length,
			proposals: sent.map(({ id, path, title, kind, status }) => ({ id, path, title, kind, status })),
			dropped,
			usage,
		};
		return {
			nights: [record, ...memory.nights].slice(0, NIGHTS),
			...(sent.length > 0 ? { tellAt: tellTime(Date.now(), settings.tellAt) } : {}),
		};
	});
	return error !== "";
}

/**
 * Open sessions to ask for the model through, as a provider with its own configuration wants: those that an idea came
 * from or became, then any task's.
 */
async function sessionsFor(ideas: readonly Idea[], ctx: ServerCtx): Promise<SessionId[]> {
	const home = (await ctx.get(OneThing, { kind: TasksKind.name })).thing.value;
	const found = await ctx.get(TasksKind.contract, { workspace: PI_WORKSPACE, thing: home as never });
	const tasks = await until(withTicks(found, "manage")!.tasks, () => true, ctx);
	const sessions: SessionId[] = [];
	for (const session of new Set([
		...ideas.flatMap(({ session: from, task }) => [from, task]),
		...tasks.map((task) => task.session),
	])) {
		if (sessions.length === 5) break;
		if (session !== "" && (await sessionOf(session as SessionId, ctx)).kind === "open") {
			sessions.push(session as SessionId);
		}
	}
	return sessions;
}

/** What a review needs of the thing it runs in. */
type Tools = {
	readonly providers: Providers;
	readonly machines: () => Parameters<typeof reachMachine>[1];
};

/** Looks at the ideas and suggests, or with `preview` only says what it would. Answers whether it failed. */
async function reviewIdeas(
	stores: Stores,
	{ providers, machines }: Tools,
	trigger: ReviewRecord["trigger"],
	ctx: ServerCtx,
): Promise<boolean> {
	const settings = stores.settings.value.value;
	const preview = trigger === "preview";
	const at = Date.now();
	let usage: Usage = { input: 0, output: 0, cost: 0 };
	const record: { -readonly [Key in keyof ReviewRecord]: ReviewRecord[Key] } = {
		at,
		trigger,
		outcome: "nothing",
		error: "",
		ideas: 0,
		verdicts: [],
		suggestions: [],
		skipped: [],
		dropped: [],
		usage,
	};
	let { looked, clear }: Pick<Memory, "looked" | "clear"> = stores.memory.value.value;
	// Asked for by hand, it does all it can show; at night, what is switched on.
	const does = trigger === "night" ? settings.review : { on: true, clarify: preview || settings.review.clarify };
	try {
		if (settings.model === null) throw new Error("Choose a model first.");
		if (!(await hasIdeas(ctx))) throw new Error("The Ideas plugin isn't here.");
		const ideas = await ctx.get(IdeasReview, {}, { readyTimeout: IDEAS_MS });
		const all = await ideas.ideas({ since: at - STARTED_MS }, ctx);
		const waits = new Set(await ideas.suggested({}, ctx));
		/** What this run suggests something about. */
		const suggested = new Set<string>();
		const { repos: ticked, loose } = settings.review;
		const allowed = ({ sources }: Idea) =>
			sources.length === 0 ? loose : sources.every((source) => ticked.includes(source));
		const wanted = all.filter((idea) => allowed(idea) && !waits.has(idea.idea));

		const sessions = await sessionsFor(wanted, ctx);
		const ask: Ask = (system, input) =>
			askModel(providers, settings.model!, system, input, sessions, ctx, (spent) => {
				usage = {
					input: usage.input + spent.input,
					output: usage.output + spent.output,
					cost: usage.cost + spent.cost,
				};
			});
		if (does.on) await reviewAll();
		if (does.clarify) await clarifyAll();

		async function reviewAll(): Promise<void> {
			const sources = [...new Set(wanted.filter(({ state }) => state === "open").flatMap((idea) => idea.sources))];
			const repos: Repo[] = [];
			if (sources.length > 0) {
				const things = await ctx.get(Things, {});
				const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
				const env = (await reachMachine(things, machines(), await things.pi({}, ctx), device, ctx))?.env;
				if (env === undefined) throw new Error("This device can't be reached.");
				const since = Math.min(...wanted.map(({ createdAt }) => createdAt));
				for (const source of sources) {
					try {
						repos.push(await readRepo(env, source, since, ctx));
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						record.skipped = [...record.skipped, { path: source, why: why(error) }];
					}
				}
				const read = wanted.filter((idea) =>
					idea.sources.every((source) => repos.some((repo) => repo.source === source)),
				);
				await judge(read, repos, readerOf(env, repos, ctx));
			} else await judge(wanted, [], { file: async () => undefined });
		}

		async function clarifyAll(): Promise<void> {
			// An idea that a suggestion waits on, also one just made, comes first.
			const about = new Set([...(await ideas.suggested({}, ctx)), ...suggested]);
			const input = {
				ideas: wanted.filter(({ idea, state }) => state === "open" && !about.has(idea)),
				asked: await ideas.asked({}, ctx),
				clear,
				before: at - RESTS_MS,
			};
			const answered = input.asked.some(
				({ idea, state }) => state === "answered" && input.ideas.some((each) => each.idea === idea),
			);
			if (!answered && restedIdeas(input).length === 0) return;
			const found = await clarify(input, ask);
			record.outcome = "done";
			const asked: { title: string; questions: string[] }[] = [];
			for (const { idea, questions } of found.asking) {
				const said = questions.map(({ question, options }) => ({ question, options: [...options] }));
				const { refused } = preview
					? { refused: "" }
					: await ideas.ask({ idea: idea.idea, revision: idea.revision, questions: said }, ctx);
				if (refused === "") asked.push({ title: idea.title, questions: said.map(({ question }) => question) });
				else record.dropped = [...record.dropped, { path: idea.title, why: refused }];
			}
			record.asked = asked;
			await hand(found.suggestions, input.ideas, found.dropped);
			const revisions = new Map(input.ideas.map(({ idea, revision }) => [idea, revision]));
			const open = new Set(all.map(({ idea }) => idea));
			clear = [
				...clear.filter(({ idea }) => open.has(idea) && !found.clear.includes(idea)),
				...found.clear.map((idea) => ({ idea, revision: revisions.get(idea)! })),
			];
		}

		/** Gives what was found to Ideas, and notes what it took. */
		async function hand(
			made: readonly Suggested[],
			read: readonly Idea[],
			dropped: readonly ReviewRecord["dropped"][number][],
		): Promise<void> {
			const taken = await ideas.suggest({ suggestions: [...made], dry: preview }, ctx);
			const titles = (suggestion: Suggested) =>
				suggestion.ideas.map(({ idea }) => read.find((each) => each.idea === idea)?.title ?? idea);
			const fits = made.filter((_, index) => taken[index]?.refused === "");
			for (const { ideas: about } of fits) for (const { idea } of about) suggested.add(idea);
			record.suggestions = [
				...record.suggestions,
				...fits.map((suggestion) => ({
					kind: suggestion.kind,
					titles: titles(suggestion),
					title: suggestion.title,
					text: preview ? suggestion.text : "",
					why: suggestion.why,
					evidence: preview ? [...suggestion.evidence] : [],
				})),
			];
			record.dropped = [
				...record.dropped,
				...dropped,
				...made.flatMap((suggestion, index) => {
					const refused = taken[index]?.refused ?? "";
					return refused === "" ? [] : [{ path: titles(suggestion).join(" · "), why: refused }];
				}),
			];
		}

		async function judge(read: readonly Idea[], repos: readonly Repo[], reader: Reader): Promise<void> {
			if (unread(read, repos, looked).length === 0) return;
			const found = await review({ ideas: read, repos, looked }, reader, ask);
			record.ideas = found.looked.length;
			record.outcome = "done";
			record.verdicts = [...found.verdicts];
			await hand(found.suggestions, read, found.dropped);
			const now = new Map(read.map((idea) => [idea.idea, idea]));
			const open = new Set(all.map(({ idea }) => idea));
			looked = [
				...looked.filter(({ idea }) => open.has(idea) && !found.looked.includes(idea)),
				...found.looked.map((idea) => ({
					idea,
					revision: now.get(idea)!.revision,
					heads: headsOf(now.get(idea)!, repos),
					at,
				})),
			];
		}
	} catch (failure) {
		ctx.abortSignal?.throwIfAborted();
		record.outcome = "failed";
		record.error = why(failure);
	}
	record.usage = usage;
	await change(stores, ctx, (memory) =>
		preview
			? { reviewPreview: record }
			: {
					reviews: [record, ...memory.reviews].slice(0, NIGHTS),
					// Each step changes its own once it is through: a failure after it loses nothing.
					looked,
					clear,
					...(record.suggestions.length + (record.asked?.length ?? 0) > 0
						? { tellAt: tellTime(Date.now(), settings.tellAt) }
						: {}),
				},
	);
	return record.outcome === "failed";
}

/** The memory once `run` for `slot` has ended; asked for by hand (slot 0), it changes no schedule. */
function ended(memory: Memory, run: Run, slot: number, failed: boolean): Partial<Memory> {
	const next = (schedule: Schedule) => after(schedule, slot, failed, Date.now(), RETRY_MS);
	return {
		...(slot === 0 ? {} : run === "review" ? { reviewing: next(memory.reviewing) } : next(memory)),
		running: "",
		runningSlot: 0,
	};
}

/** Whether the ideas have a night of their own. */
const reviews = ({ review: { on, clarify } }: Settings) => on || clarify;

/** What to run now: what was asked for, or a night that is due while nothing is busy. */
function nextRun(memory: Memory, settings: Settings): { readonly run: Run; readonly slot: number } | undefined {
	if (memory.requested !== "") return { run: memory.requested, slot: 0 };
	if (Date.now() - activity.at < QUIET_MS) return undefined;
	const night = settings.on ? due(memory, Date.now(), settings.time) : undefined;
	if (night !== undefined) return { run: "night", slot: night };
	const ideas = reviews(settings) ? due(memory.reviewing, Date.now(), settings.time) : undefined;
	return ideas === undefined ? undefined : { run: "review", slot: ideas };
}

/** Raises the morning's request, unless the last one still waits for an answer. */
async function tell(stores: Stores, ctx: ServerCtx): Promise<void> {
	const { tellAt, ledger, request } = stores.memory.value.value;
	if (tellAt === 0 || Date.now() < tellAt) return;
	const count = ledger.filter((each) => each.id !== "" && isWaiting(each.status)).length;
	// Ideas that can't be reached now are left out: the memory's line comes anyway.
	const ideas = (await hasIdeas(ctx))
		? await ctx
				.get(IdeasReview, {}, { readyTimeout: IDEAS_MS })
				.then((found) => found.waiting({}, ctx))
				.catch(() => {
					ctx.abortSignal?.throwIfAborted();
					return 0;
				})
		: 0;
	let raised = request;
	let open = false;
	if (request !== "") {
		const last = await ctx.get(RequestOutcomeOf, { request: request as never });
		open = last.outcome.value.kind === "open";
		last.release();
	}
	if (!open && count + ideas > 0) {
		const things = await ctx.get(Things, {});
		const made = await raiseAsServer(
			things,
			ReviewRequest,
			{
				workspace: await things.pi({}, ctx),
				input: { count, url: count === 0 ? "" : editorOf(stores.settings.value.value), ideas },
				why: "Dreaming has something for you to decide.",
				by: { kind: "plugin", plugin: dreamingPlugin.name, name: "Dreaming" },
				key: `review-${tellAt}`,
			},
			ctx,
		);
		raised = made.request;
	}
	await change(stores, ctx, () => ({ tellAt: 0, request: raised }));
}

/** Does whatever is due now. */
async function check(stores: Stores, tools: Tools, ctx: ServerCtx): Promise<void> {
	if (inFlight) return;
	inFlight = true;
	try {
		const found = stores.memory.value.value;
		// Claimed and never ended: the server stopped in the middle of it, which is a failed attempt.
		if (found.running !== "") {
			await change(stores, ctx, (memory) => ended(memory, memory.running, memory.runningSlot, true));
		}
		const next = nextRun(stores.memory.value.value, stores.settings.value.value);
		if (next !== undefined) {
			await change(stores, ctx, () => ({ requested: "", running: next.run, runningSlot: next.slot }));
			await publish(stores, ctx);
			const preview = next.run === "preview" || next.run === "review-preview";
			const trigger = preview ? "preview" : next.slot === 0 ? "now" : "night";
			const failed =
				next.run === "review" || next.run === "review-preview"
					? await reviewIdeas(stores, tools, trigger, ctx)
					: await run(stores, tools.providers, trigger, ctx);
			await change(stores, ctx, (memory) => ended(memory, next.run, next.slot, failed));
		}
		await tell(stores, ctx);
		await publish(stores, ctx);
	} finally {
		inFlight = false;
	}
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [ReviewRequest]);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(DreamStore, {})).purge({ session }, ctx);
	});

	// What the sessions' workers copy here.
	host.serve(
		Feed,
		(_params, _principal, { session }, self) => {
			const runtime = self.registry(ServerRuntime);
			const asServer = <T>(work: (ctx: ServerCtx) => Promise<T>) =>
				runtime.value.host.root(work, BACKGROUND_CONTEXT);
			const wanted = async (ctx: ServerCtx) => {
				const store = await ctx.get(DreamStore, {});
				const { on, since, places } = await store.config({}, ctx);
				if (on === 0) return undefined;
				const found = await sessionOf(session, ctx);
				const read = found.kind === "open" && places.includes(found.parent);
				return { store, since, read, found };
			};
			const isOwner = async (person: string, ctx: ServerCtx) => {
				const key = callerKey({ kind: "person", person: person as never, name: "" } as never);
				const access = await ctx.get(OwnerAccess, { callerKey: key });
				const owner = access.owner.value;
				access.release();
				return owner;
			};
			return {
				mark: ({ conversation }) =>
					asServer(async (ctx) => {
						const now = await wanted(ctx);
						if (now === undefined) return null;
						const through = await now.store.through({ session, conversation }, ctx);
						return { through, read: now.read, since: now.since };
					}),
				add: ({ conversation, through, messages }) =>
					asServer(async (ctx) => {
						const now = await wanted(ctx);
						if (now === undefined) return null;
						const kept = [];
						for (const message of now.read ? messages : []) {
							// Only an owner's words: another person's are about them, and theirs to give.
							if (message.role === "person" && !(await isOwner(message.person, ctx))) continue;
							if (message.at >= now.since) kept.push({ ...message, text: hide(message.text) });
						}
						if (kept.length > 0 && now.found.kind === "open") {
							const { name, parent } = now.found;
							await now.store.remember({ session, name, parent }, ctx);
						}
						await now.store.add({ session, conversation, through, messages: kept }, ctx);
						return null;
					}),
				beat: async () => {
					activity.at = Date.now();
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("dreaming: a session's worker only"),
				),
		},
	);

	thingServer(host, DreamingKind, {
		values: [SettingsValue, MemoryValue, BoardValue],
		implement: ({ thing, self }) => {
			const stores: Stores = {
				settings: SettingsValue.at(self, thing),
				memory: MemoryValue.at(self, thing),
				board: BoardValue.at(self, thing),
			};
			const runtime = self.registry(ServerRuntime);
			const definitions = self.registry(ModelDefinitions);
			const machines = self.registry(MachineConnections);
			const tools: Tools = {
				providers: { definitions: () => definitions.value, hold: thingAs(self, ModelProvider) },
				machines: () => machines.value,
			};
			/** Has `run` done at the next look, unless another is under way. */
			const request = (run: Run) =>
				asServer(async (ctx) => {
					const { running, requested } = stores.memory.value.value;
					if (running !== "" || requested !== "") throw refused("A run is under way already.");
					await change(stores, ctx, () => ({ requested: run }));
					await publish(stores, ctx);
				});
			const asServer = <T>(work: (ctx: ServerCtx) => Promise<T>) =>
				runtime.value.host.root(work, BACKGROUND_CONTEXT);

			return {
				settings: () => stores.settings.value,
				board: () => stores.board.value,
				configure: async (next) => {
					const wrong = problem(next);
					if (wrong !== undefined) throw refused(wrong);
					await asServer(async (ctx) => {
						const before = stores.settings.value.value;
						const store = await ctx.get(DreamStore, {});
						const { since } = await store.config({}, ctx);
						const now = Date.now();
						const turnedOn = next.on && !before.on;
						await stores.settings.update(() => next, ctx);
						await store.configure(
							{ on: next.on ? 1 : 0, since: turnedOn ? now : since, places: [...next.places] },
							ctx,
						);
						// Off, nothing copied is kept.
						if (!next.on) await store.drop({ keys: [], session: "", before: Number.MAX_SAFE_INTEGER }, ctx);
						// The first night is the next one, not one for a time that has passed.
						if (turnedOn || next.time !== before.time) {
							await change(stores, ctx, () => ({ slot: lastSlot(now, next.time), attempts: 0, retryAt: 0 }));
						}
						if ((reviews(next) && !reviews(before)) || next.time !== before.time) {
							const reviewing = { slot: lastSlot(now, next.time), attempts: 0, retryAt: 0 };
							await change(stores, ctx, () => ({ reviewing }));
						}
						await publish(stores, ctx);
					});
					return null;
				},
				run: async ({ preview }) => {
					const lacking = missing(stores.settings.value.value);
					if (lacking !== undefined) throw refused(lacking);
					await request(preview ? "preview" : "night");
					return null;
				},
				review: async ({ preview }) => {
					if (stores.settings.value.value.model === null) throw refused("Choose a model first.");
					await request(preview ? "review-preview" : "review");
					return null;
				},
				check: async () => {
					await asServer((ctx) => check(stores, tools, ctx));
					return null;
				},
			};
		},
	});

	// The loop runs from the start, whether or not a page asks for the thing.
	contribute(host, dreamingPlugin.id("run"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			const step = async () => {
				await runtime.value.host.root(async (root) => {
					const own = (await root.get(OneThing, { kind: DreamingKind.name })).thing.value;
					if (own === "") return;
					const found = await root.get(DreamingKind.contract, { workspace: PI_WORKSPACE, thing: own as never });
					await withTicks(found, "manage")!.check({}, root);
				}, ctx);
			};
			void (async () => {
				while (ctx.abortSignal?.aborted !== true) {
					await sleep(TICK_MS, ctx);
					await step().catch((error: unknown) => {
						if (ctx.abortSignal?.aborted !== true) reportError("dreaming: a check failed", error, ctx);
					});
				}
			})().catch(() => undefined);
		});
	});

	host.serve(
		DreamingHome,
		(_params, _principal, _admitted, self) => ({ thing: self.get(OneThing, { kind: DreamingKind.name }).thing }),
		{ admit: admitOwner },
	);
});
