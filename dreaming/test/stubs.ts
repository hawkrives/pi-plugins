// Stand-ins for the two services a night talks to: Memento's MCP endpoint, and a model behind an OpenAI-compatible
// address. Neither is ever the real one.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

async function listen(handle: (body: string, request: IncomingMessage, response: ServerResponse) => unknown) {
	const server: Server = createServer((request, response) => {
		let body = "";
		request.setEncoding("utf8");
		request.on("data", (chunk) => {
			body += chunk;
		});
		request.on("end", () => handle(body, request, response));
	});
	await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
	const { port } = server.address() as { port: number };
	const close = () => {
		server.closeAllConnections();
		return new Promise((done) => server.close(done));
	};
	return { url: `http://127.0.0.1:${port}`, close };
}

// biome-ignore lint/suspicious/noExplicitAny: a stand-in reads whatever it is sent.
type Json = Record<string, any>;

export async function mementoStub(token: string) {
	const pages = new Map<string, { title: string; body: string }>();
	const proposals: (Json & { id: string; status: string; intent: string; changes: Json[] })[] = [];
	const calls: { name: string; args: Json }[] = [];
	const failing = { propose: false, cut: false };

	const answer = (name: string, args: Json): Json => {
		const ok = (data: Json) => ({ status: "success", data, repo_revision: "r1" });
		if (name === "memory_status") return ok({ repo_revision: "r1" });
		if (name === "memory_search") {
			const words = String(args.query).toLowerCase().split(/\s+/);
			const results = [...pages]
				.filter(([path, page]) => words.some((word) => `${path} ${page.body}`.toLowerCase().includes(word)))
				.map(([path, page]) => ({ path, title: page.title }));
			return ok({ results });
		}
		if (name === "memory_read") {
			const page = pages.get(args.id_or_path);
			if (page === undefined)
				return {
					status: "error",
					error_class: "validation_error",
					message: `path does not exist: ${args.id_or_path}`,
				};
			return ok({ path: args.id_or_path, frontmatter: { title: page.title }, body: page.body });
		}
		const [{ op, args: given }] = args.plan.operations;
		const step = (data: Json) => ok({ trace: [{ op, status: "success", data }] });
		if (op === "proposal_list") {
			const rows = proposals.map(({ id, ...rest }) => ({ proposal_id: id, ...rest }));
			return step({ proposals: rows, next_cursor: null });
		}
		if (failing.propose) return ok({ trace: [{ op, status: "error", message: "the store is busy" }] });
		const id = `p${proposals.length + 1}`;
		proposals.push({ ...given, id, status: "submitted", intent: given.intent, changes: given.changes });
		return step(failing.cut ? { truncated: true } : { proposal: { proposal_id: id } });
	};

	const server = await listen((body, request, response) => {
		if (request.headers.authorization !== `Bearer ${token}`) {
			response.writeHead(401).end();
			return;
		}
		const message = JSON.parse(body);
		// As Memento does: it speaks an older version than the client offers, and wants it named from then on.
		if (message.method !== "initialize" && request.headers["mcp-protocol-version"] !== "2025-03-26") {
			response.writeHead(400).end();
			return;
		}
		if (message.id === undefined) {
			response.writeHead(202).end();
			return;
		}
		let result: Json = { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "stub" } };
		if (message.method === "tools/call") {
			calls.push({ name: message.params.name, args: message.params.arguments });
			result = { structuredContent: answer(message.params.name, message.params.arguments) };
		}
		response.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s1" });
		response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
	});
	return { ...server, url: `${server.url}/mcp`, pages, proposals, calls, failing };
}

/** `say` answers each request from its system prompt and its input. */
export async function modelStub(say: (system: string, input: Json) => string | Promise<string>) {
	const requests: Json[] = [];
	const server = await listen(async (body, _request, response) => {
		const asked = JSON.parse(body) as Json;
		requests.push(asked);
		const textOf = (content: unknown) =>
			typeof content === "string" ? content : (content as Json[]).map((part) => part.text ?? "").join("");
		const [system, user] = asked.messages as Json[];
		// A night's input is JSON; a session agent's, which gets the same stand-in, isn't.
		const input = textOf(user!.content);
		const content = await say(textOf(system!.content), input.startsWith("{") ? JSON.parse(input) : {});
		const chunk = (choice: Json, more: Json = {}) =>
			`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: asked.model, choices: [{ index: 0, ...choice }], ...more })}\n\n`;
		response.writeHead(200, { "content-type": "text/event-stream" });
		response.write(chunk({ delta: { role: "assistant", content }, finish_reason: null }));
		response.write(
			chunk(
				{ delta: {}, finish_reason: "stop" },
				{ usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } },
			),
		);
		response.end("data: [DONE]\n\n");
	});
	return { ...server, url: `${server.url}/v1`, requests };
}
