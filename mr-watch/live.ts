// What GitLab pushes: a websocket per host, subscribed to each watched MR, saying which to look at now. Ported from mosa
// (rex-orca), src/mrwatch/live.rs.

import type { MrRef } from "../shared/forge/refs.ts";
import { type Cable, type CableConfig, type CableEvent, gitlabCable, openCable } from "./cable.ts";
import type { MrState } from "./state.ts";

/** How long to wait before trying a refused login again. */
const LOGIN_RETRY = 60_000;

/** GraphQL channel of a subscription; `nonce` keeps two subscriptions to the same query apart. */
const graphql = (nonce: string, operationName: string, query: string, id: string) => ({
	channel: "GraphqlChannel",
	query,
	variables: { id },
	operationName,
	nonce,
});

const numberOf = (gid: string) => Number(gid.split("/").at(-1));

/** The channels that tell of changes to an MR, each under `<what> <url>`. */
export function channels(ref: MrRef, state: MrState): Map<string, object> {
	const out = new Map<string, object>();
	const gids = state.gitlab;
	if (gids === undefined) return out;
	const add = (what: string, query: string, id: string) =>
		out.set(`${what} ${ref.url}`, graphql(`${what} ${ref.url}`, what, query, id));
	add(
		"mergeStatus",
		"subscription mergeStatus($id: IssuableID!) { mergeRequestMergeStatusUpdated(issuableId: $id) { ... on MergeRequest { id } } }",
		gids.mr,
	);
	add(
		"approvals",
		"subscription approvals($id: IssuableID!) { mergeRequestApprovalStateUpdated(issuableId: $id) { ... on MergeRequest { id } } }",
		gids.mr,
	);
	if (state.pipeline !== undefined) {
		add(
			"pipelineStatus",
			"subscription pipelineStatus($id: CiPipelineID!) { ciPipelineStatusUpdated(pipelineId: $id) { id } }",
			state.pipeline.id,
		);
	}
	// GitLab's GraphQL comment subscription covers issues only; its own MR page listens here.
	out.set(`notes ${ref.url}`, {
		channel: "Noteable::NotesChannel",
		project_id: numberOf(gids.project),
		noteable_type: "merge_request",
		noteable_id: numberOf(gids.mr),
	});
	return out;
}

type Host = {
	cable?: Cable;
	up: boolean;
	keys: Set<string>;
	urls: Set<string>;
	/** Those whose subscriptions failed. */
	failed: Set<string>;
	retryAt: number;
};

const urlOf = (key: string) => key.slice(key.indexOf(" ") + 1);

export class Live {
	#hosts = new Map<string, Host>();
	/** The MRs to look at, from what arrived since they were last taken. */
	#pushed = new Set<string>();
	#config: (host: string, token: string) => CableConfig;

	constructor(
		config = (host: string, token: string) => gitlabCable(`wss://${host}/-/cable`, `https://${host}`, token),
	) {
		this.#config = config;
	}

	/**
	 * Listens for these GitLab MRs and no others. `tokenOf` answers the login held for a host, `undefined` without one.
	 */
	async follow(
		watches: readonly { ref: MrRef; state: MrState }[],
		tokenOf: (host: string) => Promise<string | undefined>,
	): Promise<void> {
		const wanted = Map.groupBy(
			watches.filter((watch) => watch.ref.forge === "gitlab"),
			(watch) => watch.ref.host,
		);
		for (const [name, host] of this.#hosts) {
			if (wanted.has(name)) continue;
			host.cable?.close();
			this.#hosts.delete(name);
		}
		for (const [name, all] of wanted) {
			const host = this.#hosts.get(name) ?? {
				up: false,
				keys: new Set(),
				urls: new Set(),
				failed: new Set(),
				retryAt: 0,
			};
			this.#hosts.set(name, host);
			host.urls = new Set(all.map((watch) => watch.ref.url));
			host.failed = new Set([...host.failed].filter((url) => host.urls.has(url)));
			if (host.cable === undefined && Date.now() >= host.retryAt) {
				const token = await tokenOf(name);
				if (token === undefined) host.retryAt = Date.now() + LOGIN_RETRY;
				else {
					host.failed.clear();
					host.keys.clear();
					host.cable = openCable(this.#config(name, token), (event) => this.#heard(host, event));
				}
			}
			const subscriptions = new Map(all.flatMap((watch) => [...channels(watch.ref, watch.state)]));
			for (const key of host.keys) if (!subscriptions.has(key)) host.cable?.unsubscribe(key);
			for (const [key, channel] of subscriptions) host.cable?.subscribe(key, channel);
			host.keys = new Set(subscriptions.keys());
		}
	}

	#heard(host: Host, event: CableEvent) {
		const all = () => {
			for (const url of host.urls) this.#pushed.add(url);
		};
		switch (event.kind) {
			case "changed":
				this.#pushed.add(urlOf(event.key));
				return;
			case "failed":
				host.failed.add(urlOf(event.key));
				this.#pushed.add(urlOf(event.key));
				return;
			case "up":
				host.up = true;
				if (event.again) all();
				return;
			case "down":
				// Looked at once now: the wait between looks was long while pushes came.
				host.up = false;
				all();
				return;
			case "refused":
				// glab renews its login as the looks go on, so a later try reads a new token.
				delete host.cable;
				host.up = false;
				host.retryAt = Date.now() + LOGIN_RETRY;
				all();
		}
	}

	/** The links of the MRs to look at now. */
	take(): Set<string> {
		const pushed = this.#pushed;
		this.#pushed = new Set();
		return pushed;
	}

	/** Whether `ref`'s changes are pushed, so that looking seldom is enough. */
	covers(ref: MrRef): boolean {
		const host = this.#hosts.get(ref.host);
		return ref.forge === "gitlab" && host?.up === true && !host.failed.has(ref.url);
	}

	close(): void {
		for (const host of this.#hosts.values()) host.cable?.close();
		this.#hosts.clear();
	}
}
