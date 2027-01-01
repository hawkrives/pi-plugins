// A small client of Memento's MCP endpoint (Streamable HTTP): the few operations a night needs. It can only propose.

/** A page as a search finds it. */
export type Found = { readonly path: string; readonly title: string };

export type Page = { readonly path: string; readonly title: string; readonly body: string };

/** A proposal as the list has it. */
export type Proposal = {
	readonly id: string;
	readonly status: string;
	readonly intent: string;
	readonly paths: readonly string[];
};

export type Change = {
	readonly kind: "create" | "patch";
	readonly path: string;
	readonly body: string;
	readonly title?: string;
	readonly concept_type?: string;
	readonly description?: string;
	readonly tags?: readonly string[];
};

export class MementoError extends Error {
	readonly class: string;
	constructor(words: string, errorClass = "") {
		super(`Memento: ${words}`);
		this.class = errorClass;
	}
}

const PROTOCOL = "2025-06-18";
const TIMEOUT_MS = 30_000;
/** Memento bounds an answer's size, so the list is read in small pages, at most `LIST_PAGES`. */
const LIST_LIMIT = 20;
const LIST_PAGES = 100;

type Json = Record<string, unknown>;

export class Memento {
	readonly #url: string;
	readonly #token: string;
	#session: string | undefined;
	/** The version the server answered `initialize` with, which every later request names. */
	#protocol: string | undefined;
	#opened: Promise<void> | undefined;
	#id = 0;

	constructor(url: string, token: string) {
		this.#url = url;
		this.#token = token;
	}

	async #post(message: Json): Promise<Json | undefined> {
		const response = await fetch(this.#url, {
			method: "POST",
			headers: {
				authorization: `Bearer ${this.#token}`,
				accept: "application/json, text/event-stream",
				"content-type": "application/json",
				...(this.#session === undefined ? {} : { "mcp-session-id": this.#session }),
				...(this.#protocol === undefined ? {} : { "mcp-protocol-version": this.#protocol }),
			},
			body: JSON.stringify(message),
			redirect: "error",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		}).catch((error: unknown) => {
			throw new MementoError(`can't be reached (${error instanceof Error ? error.message : String(error)})`);
		});
		this.#session = response.headers.get("mcp-session-id") ?? this.#session;
		const text = await response.text();
		if (!response.ok) throw new MementoError(`answered ${response.status}`);
		if (message.id === undefined) return undefined;
		const answers = response.headers.get("content-type")?.includes("text/event-stream")
			? text.split(/\r?\n\r?\n/).map((event) =>
					event
						.split(/\r?\n/)
						.flatMap((line) => (line.startsWith("data:") ? [line.slice(5)] : []))
						.join(""),
				)
			: [text];
		for (const answer of answers) {
			if (answer.trim() === "") continue;
			const parsed = JSON.parse(answer) as { id?: unknown; result?: Json; error?: { message?: string } };
			if (parsed.id !== message.id) continue;
			if (parsed.error !== undefined) throw new MementoError(parsed.error.message ?? "refused the request");
			return parsed.result;
		}
		throw new MementoError("gave no answer");
	}

	async #open(): Promise<void> {
		const opened = await this.#post({
			jsonrpc: "2.0",
			id: ++this.#id,
			method: "initialize",
			params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "dreaming", version: "1" } },
		});
		this.#protocol = String(opened?.protocolVersion ?? PROTOCOL);
		await this.#post({ jsonrpc: "2.0", method: "notifications/initialized" });
	}

	/** Calls tool `name`; its envelope's `data`. */
	async #call(name: string, args: Json): Promise<Json> {
		this.#opened ??= this.#open();
		await this.#opened;
		const result = await this.#post({
			jsonrpc: "2.0",
			id: ++this.#id,
			method: "tools/call",
			params: { name, arguments: args },
		});
		const content = (result?.content as { text?: string }[] | undefined)?.[0]?.text;
		const envelope = (result?.structuredContent ?? JSON.parse(content ?? "{}")) as Json;
		if (envelope.status === "error" || result?.isError === true) {
			throw new MementoError(String(envelope.message ?? content ?? "failed"), String(envelope.error_class ?? ""));
		}
		return (envelope.data ?? {}) as Json;
	}

	/** Runs one operation of `memory_execute`. */
	async #execute(op: string, args: Json): Promise<Json> {
		const data = await this.#call("memory_execute", { plan: { operations: [{ op, args }], stop_on_error: true } });
		const [step] = (data.trace ?? []) as { status?: string; message?: string; error_class?: string; data?: Json }[];
		if (step?.status !== "success") throw new MementoError(step?.message ?? `${op} failed`, step?.error_class);
		return step.data ?? {};
	}

	async revision(): Promise<string> {
		return String((await this.#call("memory_status", {})).repo_revision ?? "");
	}

	async search(query: string): Promise<Found[]> {
		const data = await this.#call("memory_search", { query, limit: 5 });
		return ((data.results ?? []) as Found[]).map(({ path, title }) => ({ path, title }));
	}

	/** The page at `path`; `undefined` when there is none. */
	async read(path: string): Promise<Page | undefined> {
		try {
			const data = await this.#call("memory_read", { id_or_path: path });
			const title = String((data.frontmatter as Json | undefined)?.title ?? "");
			return { path: String(data.path ?? path), title, body: String(data.body ?? "") };
		} catch (error) {
			// A missing page is a `validation_error` that says so.
			if (
				error instanceof MementoError &&
				(error.class === "not_found" || /path does not exist/.test(error.message))
			)
				return undefined;
			throw error;
		}
	}

	/** Every proposal these credentials may see, the history too. */
	async proposals(): Promise<Proposal[]> {
		const found: Proposal[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < LIST_PAGES; page++) {
			const data = await this.#execute("proposal_list", {
				status: "all",
				limit: LIST_LIMIT,
				...(cursor === undefined ? {} : { cursor }),
			});
			for (const row of (data.proposals ?? []) as Json[]) {
				const changes = (row.changes ?? []) as Json[];
				found.push({
					id: String(row.proposal_id),
					status: String(row.status),
					intent: String(row.intent ?? ""),
					paths: changes.flatMap(({ path }) => (typeof path === "string" ? [path] : [])),
				});
			}
			if (typeof data.next_cursor !== "string") break;
			cursor = data.next_cursor;
		}
		return found;
	}

	/** Proposes one change; the proposal's id. */
	async propose(change: Change, intent: string, rationale: string): Promise<string> {
		const base_revision = await this.revision();
		const data = await this.#execute("propose", { intent, rationale, base_revision, changes: [change] });
		let id = (data.proposal as Json | undefined)?.proposal_id;
		// An answer too large is cut after the proposal was made: the list still names it.
		if (typeof id !== "string") id = (await this.proposals()).find((each) => each.intent === intent)?.id;
		if (typeof id !== "string") throw new MementoError("named no proposal");
		return id;
	}
}
