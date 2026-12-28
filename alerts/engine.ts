// The one object that watches and sends: every few seconds it reads the owner's Inbox, drops what they are looking at,
// and sends what has waited long enough. A session's worker tells it of runs that ended.

import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Context,
	epochNow,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	RequestInbox,
	reportError,
	SessionId,
	str,
	type Tx,
	uuidv7,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { DEFAULTS, Device, Settings, View } from "./contract.ts";
import { alertsPlugin } from "./plugin.ts";
import { due, type Item, isRequest, type Kind, kindOf, quietAt, words } from "./policy.ts";
import { Config, Log, Phones, Waiting } from "./store.ts";
import { newKeyPair, type Subscription, send } from "./webpush.ts";

/** Whom a push service may write to about this sender. */
const SUBJECT = "https://github.com/hawkrives/pi-plugins";
const LOG_KEPT = 100;
/** The most requests read from the Inbox: past it, the alert's count is low. */
const INBOX_KEPT = 200;

export const Engine = alertsPlugin.local("engine", {
	version: 1,
	params: {},
	members: {
		view: View,
		connect: method(Device),
		remove: method(obj({ phone: str() })),
		configure: method(Settings),
		test: method(),
		looking: method(obj({ session: SessionId })),
		ended: method(obj({ session: SessionId, outcome: oneOf("failed", "finished"), ms: int({ min: 0 }) })),
	},
});

const millis = (name: string, fallback: number) => Number(process.env[name] ?? fallback);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const decode = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder().decode(bytes)) as T;

/** Refuses an address that isn't https (a loopback one aside, as a test's). */
function checkAddress(address: string): void {
	const { protocol, hostname } = new URL(address);
	if (protocol !== "https:" && !(protocol === "http:" && hostname === "127.0.0.1")) {
		throw invalid("args", "alerts: the address must be https");
	}
}

async function all<T>(rows: AsyncIterable<T>): Promise<T[]> {
	const found: T[] = [];
	for await (const row of rows) found.push(row);
	return found;
}

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Engine, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const secrets = self.get(Secrets, {});
		const config = self.table(Config);
		const phones = self.table(Phones);
		const waiting = self.table(Waiting);
		const log = self.table(Log);
		const view = self.writable<View>({ publicKey: "", settings: DEFAULTS, phones: [], log: [] });
		/** When the owner was last seen looking at each session. */
		const seen = new Map<string, number>();
		const looked = (session: string, now: number) =>
			now - (seen.get(session) ?? 0) < millis("PI_ALERTS_LOOKING_MS", 45_000);

		const allPhones = (tx: Tx) => all(tx.rows(phones, query(Phones)));
		const settingsIn = async (tx: Tx) => (await tx.get(config, { id: "" }))?.settings ?? DEFAULTS;

		/** This Pi's push key, made and sealed the first time. */
		const keys = async (ctx: Context) => {
			let row = await self.tx((tx) => tx.get(config, { id: "" }), ctx);
			if (row === undefined) {
				const made = newKeyPair();
				const key = await secrets.seal({ value: encode(made.privateKey) }, ctx);
				row = await self.tx(async (tx) => {
					const current = await tx.get(config, { id: "" });
					if (current !== undefined) return current;
					const next = { id: "", settings: DEFAULTS, publicKey: made.publicKey, key };
					tx.put(config, next);
					return next;
				}, ctx);
			}
			return row;
		};

		const publish = async (ctx: Context) => {
			const { publicKey } = await keys(ctx);
			const next = await self.tx(async (tx) => {
				const sent = await all(tx.rows(log, query(Log)));
				return {
					publicKey,
					settings: await settingsIn(tx),
					phones: (await allPhones(tx))
						.map(({ id, label, endpoint, addedAt }) => ({ id, label, endpoint, addedAt }))
						.sort((a, b) => a.addedAt - b.addedAt),
					log: sent.sort((a, b) => b.id.localeCompare(a.id)),
				};
			}, ctx);
			view.set(next);
		};

		/** Sends `title` and `body`, opening `path`, to every device, and records how each went. */
		const deliver = async (title: string, body: string, path: string, ctx: Context) => {
			const { publicKey, key } = await keys(ctx);
			const privateKey = decode<string>(await secrets.unseal({ sealed: key }, ctx));
			for (const phone of await self.tx(allPhones, ctx)) {
				let problem = "";
				try {
					const device = decode<Subscription>(await secrets.unseal({ sealed: phone.device }, ctx));
					const navigate = `${phone.origin}${path}`;
					// The shape Safari opens by itself (Declarative Web Push); the worker reads it elsewhere.
					const payload = JSON.stringify({ web_push: 8030, notification: { title, body, navigate } });
					problem = await attempt(device, payload, { publicKey, privateKey }, ctx);
				} catch (error) {
					problem = why(error);
				}
				await self.tx(async (tx) => {
					if (problem === "gone") tx.delete(phones, { id: phone.id });
					tx.put(log, { id: uuidv7(), at: epochNow(), title, body, phone: phone.label, problem });
					const old = (await all(tx.rows(log, query(Log)))).sort((a, b) => b.id.localeCompare(a.id));
					for (const { id } of old.slice(LOG_KEPT - 1)) tx.delete(log, { id });
				}, ctx);
			}
			await publish(ctx);
		};

		/** The requests waiting for the owner, read as their own Inbox shows them. */
		const inbox = (ctx: Context) =>
			runtime.value.host.root(async (root) => {
				const owner = await (await root.get(People, {})).owner({}, root);
				const principal = { kind: "person" as const, ...owner };
				return runtime.value.host.root(
					async (own) => {
						const held = await own.get(RequestInbox, {});
						const found: Item[] = [];
						let after: string | undefined;
						do {
							const page = await held.actionablePage(
								{ limit: 25, ...(after === undefined ? {} : { after: after as never }) },
								own,
							);
							for (const row of page.rows) {
								found.push({
									key: `request:${row.request}`,
									kind: kindOf(row.type),
									session: row.conversation?.session ?? "",
									place: row.workspace,
									since: row.raisedAt,
								});
							}
							after = page.next;
						} while (after !== undefined && found.length < INBOX_KEPT);
						return found;
					},
					ctx,
					{ principal },
				);
			}, ctx);

		const sessionName = async (session: string, ctx: Context) => {
			try {
				return await runtime.value.host.root(
					async (root) => (await root.get(Workspace, { workspace: session as SessionId })).info.value.name,
					ctx,
				);
			} catch {
				return "";
			}
		};

		const tick = async (ctx: Context) => {
			const connected = (await self.tx(allPhones, ctx)).length > 0;
			const settings = await self.tx(settingsIn, ctx);
			const open = connected && settings.requests ? await inbox(ctx) : [];
			const now = epochNow();
			const items = await self.tx(async (tx) => {
				const rows = new Map((await all(tx.rows(waiting, query(Waiting)))).map((row) => [row.key, row]));
				const openKeys = new Set(open.map(({ key }) => key));
				for (const item of open) {
					if (rows.has(item.key)) continue;
					const row = { ...item, sent: 0 };
					tx.put(waiting, row);
					rows.set(row.key, row);
				}
				const unsent: Item[] = [];
				for (const row of rows.values()) {
					const item: Item = { ...row, kind: row.kind as Kind };
					// Answered, or nobody to tell; a run's end the owner has seen for themselves.
					const over = isRequest(item) ? !openKeys.has(item.key) : !connected || looked(item.session, now);
					if (over) tx.delete(waiting, { key: item.key });
					else if (row.sent === 0 && !looked(item.session, now)) unsent.push(item);
				}
				if (quietAt(settings.quiet, now)) return [];
				const chosen = due(unsent, settings.delaySeconds, now);
				for (const item of chosen) {
					if (isRequest(item)) tx.update(waiting, { key: item.key }, { sent: 1 });
					else tx.delete(waiting, { key: item.key });
				}
				return chosen;
			}, ctx);
			if (items.length === 0) return;
			const sessions = new Set(items.map(({ session }) => session));
			const [only] = sessions;
			const name = settings.names && sessions.size === 1 && only ? await sessionName(only, ctx) : "";
			const { title, body, path } = words(items, name);
			await deliver(title, body, path, ctx);
		};

		self.onLive(async (ctx) => {
			let published = false;
			const stopped = () => ctx.abortSignal?.aborted === true;
			while (!stopped()) {
				try {
					// Fails until Pi's vault is ready.
					if (!published) await publish(ctx);
					published = true;
					await tick(ctx);
				} catch (error) {
					const early = (error as { code?: string }).code === "pi.secrets.key-missing";
					if (!stopped() && !early) reportError("alerts: nothing could be checked", error, ctx);
				}
				await sleep(millis("PI_ALERTS_TICK_MS", 5000), undefined, { signal: ctx.abortSignal }).catch(() => {});
			}
		});

		return {
			view: self.derive([view], ([value]) => value),
			connect: async ({ endpoint, p256dh, auth, origin, label }, ctx) => {
				checkAddress(endpoint);
				checkAddress(origin);
				const sealed = await secrets.seal({ value: encode({ endpoint, p256dh, auth }) }, ctx);
				const id = hash(endpoint);
				await self.tx(async (tx) => {
					tx.put(phones, {
						id,
						endpoint: id,
						label,
						origin: new URL(origin).origin,
						device: sealed,
						addedAt: epochNow(),
					});
				}, ctx);
				await publish(ctx);
				return null;
			},
			remove: async ({ phone }, ctx) => {
				await self.tx(async (tx) => tx.delete(phones, { id: phone }), ctx);
				await publish(ctx);
				return null;
			},
			configure: async (settings, ctx) => {
				await keys(ctx);
				await self.tx(async (tx) => {
					tx.update(config, { id: "" }, { settings });
					for (const row of await all(tx.rows(waiting, query(Waiting)))) {
						const off =
							(row.kind === "failed" && !settings.failures) || (row.kind === "finished" && !settings.longRuns);
						if (off) tx.delete(waiting, { key: row.key });
					}
				}, ctx);
				await publish(ctx);
				return null;
			},
			test: async (ctx) => {
				await deliver("Pi", "This is a test alert", "/", ctx);
				return null;
			},
			looking: async ({ session }) => {
				seen.set(session, epochNow());
				return null;
			},
			ended: async ({ session, outcome, ms }, ctx) => {
				await self.tx(async (tx) => {
					const settings = await settingsIn(tx);
					const key = `run:${session}`;
					const now = epochNow();
					const wanted =
						outcome === "failed"
							? settings.failures
							: settings.longRuns &&
								ms >= settings.longMinutes * millis("PI_ALERTS_MINUTE_MS", 60_000) &&
								// A finished run isn't kept for the morning.
								!quietAt(settings.quiet, now);
					// A later run that needs no alert takes back an earlier one's: the session went on.
					if (!wanted || looked(session, now) || (await allPhones(tx)).length === 0) {
						tx.delete(waiting, { key });
						return;
					}
					const kind: Kind = outcome;
					tx.put(waiting, { key, kind, session, place: session, since: now, sent: 0 });
				}, ctx);
				return null;
			},
		};
	});
}

const why = (error: unknown): string => {
	const cause = (error as { cause?: { code?: string } }).cause?.code;
	return cause ?? (error instanceof Error ? error.name : "unknown");
};

/** Sends, trying again when the service is busy or unreachable; answers `""`, `"gone"` or why not. */
async function attempt(
	device: Subscription,
	payload: string,
	keys: { publicKey: string; privateKey: string },
	ctx: Context,
): Promise<string> {
	let problem = "";
	for (const wait of [0, 1, 5]) {
		await sleep(wait * millis("PI_ALERTS_RETRY_MS", 1000), undefined, { signal: ctx.abortSignal });
		try {
			const status = await send(device, payload, keys, SUBJECT);
			if (status >= 200 && status < 300) return "";
			if (status === 404 || status === 410) return "gone";
			problem = `the push service answered ${status}`;
			if (status !== 429 && status < 500) break;
		} catch (error) {
			problem = why(error);
		}
	}
	return problem;
}
