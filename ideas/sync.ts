// This Pi and one other: who it is in the pair, the token between them, the two routes that main answers, and the other
// machine's loop that asks.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hostname } from "node:os";
import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Ctx,
	checkValue,
	contribute,
	epochNow,
	type FacetHost,
	int,
	json,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	reportError,
	type Static,
	sleep,
	str,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { Sealed, Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Clones } from "./clones.ts";
import { IdeaId, SyncStatus, Would } from "./contract.ts";
import { ideasPlugin } from "./plugin.ts";
import { isProject, ownerOf, type Side } from "./shared.ts";
import { IdeasStore, refused } from "./store.ts";
import { Answered, Asked, type Terms } from "./synced.ts";
import { trade } from "./trade.ts";

/** Raised when what the machines say to each other changes: two that differ don't sync. */
const PROTOCOL = 1;
const SYNC_PATH = ideasPlugin.route("sync");
const TAKE_PATH = ideasPlugin.route("take");
const BODY_MAX = 8 * 1024 * 1024;
const TIMEOUT = 20_000;
/** How long after a change here it is sent, so that several go together. */
const soonAfter = () => Number(process.env.PI_IDEAS_SOON_MS ?? 2000);
const every = () => Number(process.env.PI_IDEAS_SYNC_MS ?? 60_000);

/** One row, `id` `""`. */
const Config = ideasPlugin.table("sync", {
	version: 1,
	columns: {
		id: str(),
		side: str(),
		owners: json(arr(str()), { version: 1 }),
		/** At main: SHA-256 of the token it lets in. */
		tokenHash: str(),
		/** At the other machine: main's address and the token for it. */
		address: str(),
		token: json(arr(Sealed, { max: 1 }), { version: 1 }),
		/** How much of main's count this machine has; at main, the count's own name. */
		since: int(),
		run: str(),
		/** The other machine's name. */
		peer: str(),
		lastAt: int(),
	},
	key: ["id"],
});
type Config = {
	readonly id: string;
	readonly side: string;
	readonly owners: readonly string[];
	readonly tokenHash: string;
	readonly address: string;
	readonly token: readonly Sealed[];
	readonly since: number;
	readonly run: string;
	readonly peer: string;
	readonly lastAt: number;
};
const NONE: Config = {
	id: "",
	side: "none",
	owners: [],
	tokenHash: "",
	address: "",
	token: [],
	since: 0,
	run: "",
	peer: "",
	lastAt: 0,
};

const Envelope = { protocol: int(), name: str({ max: 200 }) };
const SyncBody = obj({ ...Envelope, asked: Asked });
const SyncReply = obj({ ...Envelope, answered: Answered });
const TakeBody = obj({
	...Envelope,
	idea: IdeaId,
	since: int({ min: 0 }),
	session: str({ min: 1, max: 100 }),
	by: str({ max: 1000 }),
	release: bool(),
});
const TakeReply = obj({ ...Envelope, refused: str({ max: 2000 }) });

export const IdeasSync = ideasPlugin.local("sync", {
	version: 1,
	params: {},
	members: {
		status: SyncStatus,
		/** The ideas that would go with `owners` listed. */
		would: method(obj({ owners: arr(str()) }), obj({ owners: arr(str()), ideas: arr(Would) })),
		/** Lists `owners`, unless an idea would go that isn't in `seen`. */
		share: method(obj({ owners: arr(str()), seen: arr(IdeaId) })),
		/** Makes this Pi main, and a new token for the other machine. */
		letIn: method(obj({}), obj({ token: str() })),
		connect: method(obj({ address: str(), token: str() })),
		/** Ends the pair here. What both have stays. */
		disconnect: method(obj({})),
		/** Syncs now; nothing at main. How it went is in `status`. */
		now: method(obj({})),
		/** Syncs in a moment: an idea changed here. */
		soon: method(obj({})),
		/**
		 * Asks main for an idea, for `session`. `own`: nobody has to be asked. `unanswered`: main gave no answer.
		 * `release`: gives it back.
		 */
		take: method(
			obj({ idea: IdeaId, session: str(), name: str(), release: bool() }),
			oneOf("own", "lent", "unanswered"),
		),
		/** This machine's names for `repos`: a clone's path where there is one. */
		here: method(obj({ repos: arr(str()) }), arr(str())),
		/** For the routes. */
		letsIn: method(obj({ token: str() }), bool()),
		answer: method(SyncBody, SyncReply),
		lend: method(TakeBody, TakeReply),
	},
});

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const myName = () => hostname().replace(/\..*$/, "").slice(0, 200);

/** The origin of an address a person typed: https, or this machine itself. */
function originOf(typed: string): string {
	const text = typed.trim();
	const url = URL.parse(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
	if (url === null || url.hostname === "") throw refused("This is no address.");
	if (url.username !== "" || url.password !== "") throw refused("The address must have no name or password in it.");
	if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) {
		throw refused("The address must start with https://.");
	}
	return url.origin;
}

/** `starting`: the ideas whose task is being made here. */
export function serveSync(host: FacetHost<PiRoamPrincipal>, starting: ReadonlySet<string>): void {
	host.serve(IdeasSync, (_params, self) => {
		const table = self.table(Config);
		const store = self.get(IdeasStore, {});
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const machines = self.registry(MachineConnections);
		const clones = new Clones(() => machines.value);
		const status = self.writable<Static<typeof SyncStatus>>({
			side: "none",
			owners: [],
			address: "",
			peer: "",
			lastAt: 0,
			problem: "",
			refused: 0,
		});
		/** How the last sync went, until the next. */
		let last = { problem: "", refused: 0 };

		const read = (ctx: Context) => self.tx(async (tx) => (await tx.get(table, { id: "" })) ?? NONE, ctx);
		const publish = async (ctx: Context) => {
			const { side, owners, address, peer, lastAt } = await read(ctx);
			status.set({ side: side as "none", owners: [...owners], address, peer, lastAt, ...last });
		};
		const keep = async (next: Partial<Config>, ctx: Context) => {
			await self.tx(async (tx) => {
				const row: Config = { ...((await tx.get(table, { id: "" })) ?? NONE), ...next };
				tx.put(table, { ...row, owners: [...row.owners], token: [...row.token] });
			}, ctx);
			await publish(ctx);
		};

		let line: Promise<unknown> = Promise.resolve();
		/** One at a time: a list of owners that changes in the middle of a sync would let its old one through. */
		const queued = <T>(work: () => Promise<T>): Promise<T> => {
			const next = line.then(work, work);
			line = next.catch(() => undefined);
			return next;
		};
		const asServer = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			runtime.value.host.root(work, BACKGROUND_CONTEXT);

		const termsFor = async (
			{ side, owners }: Pick<Config, "side" | "owners">,
			repos: readonly string[],
			ctx: Ctx<PiRoamPrincipal>,
		): Promise<Terms> => {
			const sources = await store.sources({}, ctx);
			// One named by its project may have been cloned here since.
			const wanted = [...repos, ...sources.filter(isProject)];
			return {
				side: side === "main" ? "main" : ("other" satisfies Side),
				owners: [...owners],
				clones: await clones.of(sources, wanted, ctx),
			};
		};

		/** Asks main, as the machine that holds its token. */
		const post = async <T>(
			config: Config,
			path: string,
			body: object,
			reply: Parameters<typeof checkValue>[0],
			ctx: Context,
		): Promise<T> => {
			const [sealed] = config.token;
			if (sealed === undefined) throw new Error("This Pi has no token for the other one.");
			const bytes = await secrets.unseal({ sealed }, ctx);
			const token = new TextDecoder().decode(bytes);
			bytes.fill(0);
			const sent = JSON.stringify({ protocol: PROTOCOL, name: myName(), ...body });
			let response: Response;
			let text: string;
			try {
				response = await fetch(`${config.address}${path}`, {
					method: "POST",
					headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
					body: sent,
					redirect: "error",
					signal: AbortSignal.timeout(TIMEOUT),
				});
				text = await response.text();
			} catch {
				throw new Error("The other Pi can't be reached.");
			}
			// What stands before a Pi that is off answers so.
			if (response.status >= 502) throw new Error("The other Pi can't be reached.");
			if (response.status === 401 || response.status === 403)
				throw new Error("The other Pi doesn't know this token.");
			if (response.status === 409) throw new Error("The two Pis have different versions of Ideas: update both.");
			if (response.status === 404) throw new Error("There is no Ideas that syncs at this address: update it there.");
			if (!response.ok) throw new Error(`The other Pi answered ${response.status}.`);
			let value: unknown;
			try {
				value = JSON.parse(text);
			} catch {
				value = undefined;
			}
			if (checkValue(reply, value) !== undefined) throw new Error("The other Pi gave an answer that isn't one.");
			return value as T;
		};

		/** One sync, which the caller waits for. What went wrong is in `last`. */
		const syncOnce = async (): Promise<void> => {
			const config = await read(BACKGROUND_CONTEXT);
			if (config.side !== "other") return;
			if (config.owners.length === 0) return;
			try {
				const refused = await asServer((ctx) =>
					trade(
						{ since: config.since, run: config.run },
						{
							terms: (repos) => termsFor(config, repos, ctx),
							ask: (terms, skip) => store.askMain({ terms, skip: [...skip] }, ctx),
							send: async (asked) => {
								const { answered, name } = await post<Static<typeof SyncReply>>(
									config,
									SYNC_PATH,
									{ asked },
									SyncReply,
									ctx,
								);
								if (name !== config.peer) await keep({ peer: name }, ctx);
								return answered;
							},
							take: async (terms, answered, told) => {
								await store.takeAnswer({ terms, answered, told: [...told] }, ctx);
							},
							keep: (place) => keep(place, ctx),
						},
					),
				);
				last = { problem: "", refused: refused.length };
				await keep({ lastAt: epochNow() }, BACKGROUND_CONTEXT);
			} catch (error) {
				const problem = error instanceof Error ? error.message : String(error);
				last = { ...last, problem };
				await publish(BACKGROUND_CONTEXT);
			}
		};
		/** The sync that waits for its turn: whoever asks meanwhile gets the same one. */
		let next: Promise<void> | undefined;
		const sync = (): Promise<void> => {
			next ??= queued(() => {
				next = undefined;
				return syncOnce();
			});
			return next;
		};
		let timer: ReturnType<typeof setTimeout> | undefined;
		const soon = () => {
			clearTimeout(timer);
			timer = setTimeout(() => void sync().catch(() => undefined), soonAfter());
			timer.unref();
		};

		self.onLive(async (ctx) => {
			const stopped = () => ctx.abortSignal?.aborted === true;
			await publish(ctx);
			void (async () => {
				while (!stopped()) {
					await sync().catch((error: unknown) => {
						if (!stopped()) reportError("ideas: a sync failed", error, ctx);
					});
					await sleep(every(), ctx);
				}
			})().catch(() => undefined);
		});

		/** The owners a person typed; refused when one names none. */
		const owners = (typed: readonly string[]) => {
			const found = typed.map((each) => {
				const owner = ownerOf(each);
				if (owner === undefined) throw refused(`${each} is no owner: write one as github.com/name.`);
				return owner;
			});
			return [...new Set(found)];
		};
		const wouldGo = (listed: readonly string[]) =>
			asServer(async (ctx) => {
				const { side } = await read(ctx);
				return store.shared({ terms: await termsFor({ side, owners: listed }, [], ctx) }, ctx);
			});

		return {
			status: self.derive([status], ([value]) => value),
			would: async ({ owners: typed }) => {
				const listed = owners(typed);
				const ideas = await wouldGo(listed);
				return {
					owners: listed,
					ideas: ideas.map(({ idea, title, sources, by }) => ({ idea, title, sources, by })),
				};
			},
			share: ({ owners: typed, seen }) =>
				queued(async () => {
					const listed = owners(typed);
					const ideas = await wouldGo(listed);
					if (ideas.some(({ idea }) => !seen.includes(idea))) {
						throw refused("More ideas would go than you were shown. Look again.");
					}
					const { side, run } = await read(BACKGROUND_CONTEXT);
					// Each tells everything again: what the old list kept back is known to neither.
					const again = { since: 0, run: side === "main" ? crypto.randomUUID() : run };
					await keep({ owners: listed, ...again }, BACKGROUND_CONTEXT);
					soon();
					return null;
				}),
			letIn: () =>
				queued(async () => {
					const token = `ideas-${randomBytes(32).toString("base64url")}`;
					last = { problem: "", refused: 0 };
					await keep(
						{
							side: "main",
							tokenHash: hash(token),
							address: "",
							token: [],
							since: 0,
							run: crypto.randomUUID(),
							peer: "",
							lastAt: 0,
						},
						BACKGROUND_CONTEXT,
					);
					return { token };
				}),
			connect: ({ address, token }, ctx) =>
				queued(async () => {
					const origin = originOf(address);
					const value = token.trim();
					if (!/^ideas-[\w-]{43}$/.test(value)) throw refused("This is no token from the other Pi's Ideas page.");
					const sealed = await secrets.seal({ value: new TextEncoder().encode(value) }, ctx);
					last = { problem: "", refused: 0 };
					await keep(
						{
							side: "other",
							tokenHash: "",
							address: origin,
							token: [sealed],
							since: 0,
							run: "",
							peer: "",
							lastAt: 0,
						},
						BACKGROUND_CONTEXT,
					);
					soon();
					return null;
				}),
			disconnect: () =>
				queued(async () => {
					last = { problem: "", refused: 0 };
					const { owners: listed } = await read(BACKGROUND_CONTEXT);
					await keep({ ...NONE, owners: listed }, BACKGROUND_CONTEXT);
					return null;
				}),
			now: async () => {
				await sync();
				return null;
			},
			soon: async () => {
				soon();
				return null;
			},
			take: async ({ idea, session, name, release }) => {
				const before = await read(BACKGROUND_CONTEXT);
				if (before.side !== "other") return "own";
				const shares = async () => (await wouldGo(before.owners)).some((each) => each.idea === idea);
				if (!(await shares())) return "own";
				// Main compares what it has with what this machine knows of it.
				if (!release) await sync();
				if (last.problem !== "") return "unanswered";
				const config = await read(BACKGROUND_CONTEXT);
				let answer: Static<typeof TakeReply>;
				try {
					const body = { idea, since: config.since, session, by: name, release };
					answer = await post(config, TAKE_PATH, body, TakeReply, BACKGROUND_CONTEXT);
				} catch {
					return "unanswered";
				}
				if (answer.refused !== "") throw refused(answer.refused);
				return "lent";
			},
			here: ({ repos }) =>
				asServer(async (ctx) => {
					const known = await clones.of([], repos, ctx);
					return repos.map((repo) => known.find(({ project }) => project === repo)?.path ?? repo);
				}),
			letsIn: async ({ token }, ctx) => {
				const { side, tokenHash } = await read(ctx);
				if (side !== "main" || tokenHash === "") return false;
				return timingSafeEqual(Buffer.from(hash(token)), Buffer.from(tokenHash));
			},
			answer: ({ name, asked }) =>
				queued(async () => {
					const config = await read(BACKGROUND_CONTEXT);
					const repos = asked.changes.flatMap((idea) => idea.repos);
					const answered = await asServer(async (ctx) =>
						store.answerOther({ terms: await termsFor(config, repos, ctx), run: config.run, asked }, ctx),
					);
					last = { ...last, refused: answered.refused.length };
					await keep({ peer: name, lastAt: epochNow() }, BACKGROUND_CONTEXT);
					return { protocol: PROTOCOL, name: myName(), answered };
				}),
			lend: ({ idea, since, session, by, release }) =>
				queued(async () => {
					const reply = (refused: string) => ({ protocol: PROTOCOL, name: myName(), refused });
					if (release) {
						const [found] = await store.read({ idea }, BACKGROUND_CONTEXT);
						if (found?.claim === session && found.claimAway)
							await store.unclaim({ idea, session }, BACKGROUND_CONTEXT);
						return reply("");
					}
					const config = await read(BACKGROUND_CONTEXT);
					return asServer(async (ctx) => {
						const terms = await termsFor(config, [], ctx);
						const asked = { idea, since, session, name: by, starting: starting.has(idea) };
						return reply(await store.lend({ terms, ...asked }, ctx));
					});
				}),
		};
	});

	contribute(host, ideasPlugin.id("routes"), (self) => {
		const sync = self.get(IdeasSync, {});
		/** A route only the other machine may ask, in its own protocol. */
		const route =
			(body: Parameters<typeof checkValue>[0], answer: (value: never, ctx: Context) => Promise<object>) =>
			async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
				const token = /^Bearer (\S{1,200})$/.exec(request.headers.get("authorization") ?? "")?.[1];
				if (token === undefined || !(await sync.letsIn({ token }, ctx))) return { kind: "error", status: 401 };
				const value = await request.json(BODY_MAX);
				if ((value as { protocol?: unknown } | null)?.protocol !== PROTOCOL) return { kind: "error", status: 409 };
				if (checkValue(body, value) !== undefined) return { kind: "error", status: 400 };
				return { kind: "json", value: (await answer(value as never, ctx)) as never };
			};
		self.contribute(Http, {
			routes: {
				// No person's sign-in comes with these: the token is all that lets them in.
				[`POST ${SYNC_PATH}`]: { public: true, handler: route(SyncBody, (value, ctx) => sync.answer(value, ctx)) },
				[`POST ${TAKE_PATH}`]: { public: true, handler: route(TakeBody, (value, ctx) => sync.lend(value, ctx)) },
			},
		});
	});
}
