// Conversations on Durable's own harness with pi-ai's Anthropic provider, which talks to a stand-in for the API on this
// machine: a test reads the request bodies as Anthropic would get them, and says what comes back.

import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	createRegistry,
	type Extension,
	Harness,
	loadProvider,
	MemoryStorage,
	UsageDoc,
} from "@earendil-works/pi-roam/v1/worker";

export const MODEL = "claude-opus-5-6";
/** About 20,000 tokens: as much as a compaction keeps word for word. */
export const LONG = "word ".repeat(20_000);

type Block = { readonly type: string; readonly text?: string; readonly cache_control?: unknown };
export type Body = {
	readonly system?: unknown;
	readonly tools?: unknown;
	readonly thinking?: unknown;
	readonly messages: readonly { readonly role: string; readonly content: string | readonly Block[] }[];
};
/** What the API answers: a text, or an HTTP error. */
export type Answer = { readonly text: string } | { readonly status: number };
type Answering = (body: Body) => Answer | Promise<Answer>;

export type World = Awaited<ReturnType<typeof world>>;

export async function world(extensions: (harness: () => Harness) => readonly Extension[]) {
	const bodies: Body[] = [];
	const dropped = Promise.withResolvers<void>();
	let answering: Answering = () => ({ text: LONG });
	const api = createServer(async (request, response) => {
		const body = JSON.parse(await read(request)) as Body;
		bodies.push(body);
		response.on("close", () => {
			if (!response.writableFinished) dropped.resolve();
		});
		const answer = await answering(body);
		if (response.destroyed) return;
		if ("status" in answer) {
			response.writeHead(answer.status, { "content-type": "application/json" });
			response.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "refused" } }));
			return;
		}
		response.writeHead(200, { "content-type": "text/event-stream" });
		for (const event of events(answer.text, size(body))) {
			response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		}
		response.end();
	});
	await new Promise<void>((listening) => api.listen(0, "127.0.0.1", listening));
	const baseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;

	const anthropic = (await loadProvider("anthropic"))!;
	const models = createModels();
	models.setProvider({
		...anthropic,
		auth: { apiKey: { name: "Test", resolve: async () => ({ auth: { apiKey: "test" } }) } },
		getModels: () => anthropic.getModels().map((model) => ({ ...model, baseUrl })),
	});
	const registry = createRegistry();
	let harness: Harness | undefined;
	for (const extension of extensions(() => harness!)) registry.install(extension);
	harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
	const durable = harness;
	const root = await durable.root(context, {
		agent: { model: { provider: "anthropic", modelId: MODEL }, thinkingLevel: "medium" },
	});

	return {
		harness: durable,
		root,
		bodies,
		/** Resolves once the client gave up on a request before it was answered. */
		dropped: dropped.promise,
		answer: (next: Answering) => {
			answering = next;
		},
		/** Says `text` and waits for the answer. */
		ask: async (text: string) => {
			const settled = await (await root.submit({ type: "input", content: text }, context)).wait(context);
			if (settled.status !== "done") throw new Error(`the agent did not answer: ${JSON.stringify(settled)}`);
		},
		/** What is left of the conversation for the model, as one text. */
		left: async () => JSON.stringify((await root.context(context)).messages),
		/** The tokens the conversation's requests took, as its usage has them. */
		spent: async () => {
			const usage = await durable.snapshot(UsageDoc, root.id, context);
			return usage?.models[`anthropic/${MODEL}`]?.output ?? 0;
		},
		compact: async (instructions?: string) => durable.waitForTask(await root.compact(instructions, context), context),
		close: async () => {
			await durable.close(context);
			api.closeAllConnections();
			await new Promise((closed) => api.close(closed));
		},
	};
}

/** The text of a request's last message from the user's side. */
export function lastText({ messages }: Body): string {
	const content = messages.findLast(({ role }) => role === "user")?.content ?? "";
	return typeof content === "string" ? content : content.map(({ text }) => text ?? "").join("\n");
}

/** Output tokens of every answer. */
export const OUTPUT = 7;

/** About how many tokens `body` has. */
const size = (body: Body): number => Math.ceil(JSON.stringify(body).length / 4);

function events(text: string, input: number): readonly { readonly type: string; readonly [field: string]: unknown }[] {
	const usage = { input_tokens: input, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
	const message = { id: "msg_1", type: "message", role: "assistant", model: MODEL, content: [], stop_reason: null };
	return [
		{ type: "message_start", message: { ...message, usage } },
		{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
		{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
		{ type: "content_block_stop", index: 0 },
		{ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: OUTPUT } },
		{ type: "message_stop" },
	];
}

async function read(request: IncomingMessage): Promise<string> {
	let all = "";
	for await (const part of request.setEncoding("utf8")) all += part;
	return all;
}
