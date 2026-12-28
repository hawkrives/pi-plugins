// A minimal client for GitLab's websocket, which speaks ActionCable. It says that something changed, never what.
// Ported from mosa (rex-orca), src/mrwatch/cable.rs.

export type CableConfig = {
	url: string;
	token: string;
	origin: string;
	minBackoff: number;
	maxBackoff: number;
	/** How long a connection may go without any frame before it counts as dead. GitLab pings every few seconds. */
	idleTimeout: number;
	/** How long a connection must last before the next drop counts as the first. */
	stableAfter: number;
};

export function gitlabCable(url: string, origin: string, token: string): CableConfig {
	return { url, token, origin, minBackoff: 1000, maxBackoff: 60_000, idleTimeout: 15_000, stableAfter: 60_000 };
}

export type CableEvent =
	/** Something changed under a subscription. */
	| { kind: "changed"; key: string }
	/** A subscription returned errors or was refused. */
	| { kind: "failed"; key: string }
	/** The connection is up; `again` after a drop, when every subscription was sent anew. */
	| { kind: "up"; again: boolean }
	/** A connection that was up has dropped. */
	| { kind: "down" }
	/** GitLab refused the token. The client has stopped. */
	| { kind: "refused" };

/** Node's socket takes request headers, which the DOM's type doesn't say. */
type NodeSocket = new (url: string, init: { headers: Record<string, string> }) => WebSocket;

export type Cable = {
	/** Subscribes under `key`, replacing any subscription with the same key. */
	subscribe(key: string, channel: object): void;
	unsubscribe(key: string): void;
	close(): void;
};

export function openCable(config: CableConfig, tell: (event: CableEvent) => void): Cable {
	/** Each subscription's identifier by its key, kept across reconnects. */
	const subscriptions = new Map<string, string>();
	let socket: WebSocket | undefined;
	let welcomed = false;
	let welcomedBefore = false;
	let backoff = config.minBackoff;
	let began = 0;
	let idle: NodeJS.Timeout | undefined;
	let retry: NodeJS.Timeout | undefined;
	let closed = false;

	const send = (command: "subscribe" | "unsubscribe", identifier: string) => {
		if (welcomed && socket?.readyState === 1) socket.send(JSON.stringify({ command, identifier }));
	};
	const keyOf = (identifier: unknown) => [...subscriptions].find(([, each]) => each === identifier)?.[0];

	const end = (refused: boolean) => {
		const was = socket;
		if (was === undefined) return;
		socket = undefined;
		clearTimeout(idle);
		was.close();
		if (closed) return;
		if (refused) {
			closed = true;
			tell({ kind: "refused" });
			return;
		}
		if (welcomed) {
			tell({ kind: "down" });
			if (Date.now() - began >= config.stableAfter) backoff = config.minBackoff;
		}
		welcomed = false;
		retry = setTimeout(connect, backoff);
		retry.unref();
		backoff = Math.min(backoff * 2, config.maxBackoff);
	};

	const heard = (data: unknown) => {
		// Read field by field, each checked where it is used.
		// biome-ignore lint/suspicious/noExplicitAny: see above
		let message: any;
		try {
			message = JSON.parse(String(data));
		} catch {
			return;
		}
		switch (message?.type) {
			case "welcome":
				welcomed = true;
				for (const identifier of subscriptions.values()) send("subscribe", identifier);
				tell({ kind: "up", again: welcomedBefore });
				welcomedBefore = true;
				return;
			case "ping":
			case "confirm_subscription":
				return;
			case "disconnect":
				// gitlab.com answers an invalid token with invalid_request before any welcome.
				end(message.reason === "unauthorized" || (!welcomed && message.reason === "invalid_request"));
				return;
		}
		const key = keyOf(message?.identifier);
		if (key === undefined) return;
		const errors = message.message?.result?.errors;
		const failed = message.type === "reject_subscription" || (Array.isArray(errors) && errors.length > 0);
		tell({ kind: failed ? "failed" : "changed", key });
	};

	const connect = () => {
		if (closed) return;
		began = Date.now();
		const headers = { authorization: `Bearer ${config.token}`, origin: config.origin };
		const next = new (WebSocket as unknown as NodeSocket)(config.url, { headers });
		socket = next;
		// Silence: a device that slept, or changed network.
		const alive = () => {
			clearTimeout(idle);
			idle = setTimeout(() => end(false), config.idleTimeout);
			idle.unref();
		};
		alive();
		next.addEventListener("message", (event) => {
			if (socket !== next) return;
			alive();
			heard(event.data);
		});
		for (const type of ["close", "error"] as const) {
			next.addEventListener(type, () => {
				if (socket === next) end(false);
			});
		}
	};

	connect();
	return {
		subscribe(key, channel) {
			const identifier = JSON.stringify(channel);
			const old = subscriptions.get(key);
			if (old === identifier) return;
			if (old !== undefined) send("unsubscribe", old);
			subscriptions.set(key, identifier);
			send("subscribe", identifier);
		},
		unsubscribe(key) {
			const identifier = subscriptions.get(key);
			if (identifier === undefined) return;
			subscriptions.delete(key);
			send("unsubscribe", identifier);
		},
		close() {
			closed = true;
			clearTimeout(idle);
			clearTimeout(retry);
			socket?.close();
			socket = undefined;
		},
	};
}
