// One dictation: a socket to the speech to text endpoint claude.ai's own apps use. It is undocumented (read from
// Claude Code 2.1.358 and tried against the service), so it may change.

import type { Problem } from "./contract.ts";

const URL_BASE = "wss://api.anthropic.com/api/ws/speech_to_text/voice_stream";
/** A dictation nobody sends to any more is dropped. */
const IDLE_MS = 30_000;
const OPEN_MS = 10_000;
const FINISH_MS = 8_000;

export type Stream = {
	send(audio: Uint8Array): void;
	heard(): { text: string; problem: Problem };
	finish(): Promise<{ text: string; problem: Problem }>;
	close(): void;
};

/** Node's socket takes request headers, which the DOM's type doesn't say. */
type NodeSocket = new (url: string, init: { headers: Record<string, string> }) => WebSocket;

/** Opens a dictation; `undefined`: the service refused or didn't answer. */
export function openStream(token: string, language: string, onEnd: () => void): Promise<Stream | undefined> {
	const query = new URLSearchParams({
		encoding: "linear16",
		sample_rate: "16000",
		channels: "1",
		endpointing_ms: "300",
		utterance_end_ms: "1000",
		language,
		use_conversation_engine: "true",
	});
	const socket = new (WebSocket as unknown as NodeSocket)(`${URL_BASE}?${query}`, {
		headers: { Authorization: `Bearer ${token}`, "x-app": "cli" },
	});
	const done: string[] = [];
	let interim = "";
	let problem: Problem = "";
	let closed = false;
	let finishing = false;
	let idle: ReturnType<typeof setTimeout> | undefined;
	const ended = Promise.withResolvers<void>();
	const settle = () => {
		if (interim !== "") done.push(interim);
		interim = "";
	};
	const heard = () => ({ text: [...done, interim].join(" ").trim(), problem });
	const close = () => {
		closed = true;
		clearTimeout(idle);
		socket.close();
		ended.resolve();
		onEnd();
	};
	const touch = () => {
		clearTimeout(idle);
		idle = setTimeout(close, IDLE_MS);
	};
	const stream: Stream = {
		send(audio) {
			if (closed || socket.readyState !== WebSocket.OPEN) return;
			touch();
			socket.send(audio as Uint8Array<ArrayBuffer>);
		},
		heard,
		async finish() {
			finishing = true;
			if (!closed && socket.readyState === WebSocket.OPEN) {
				socket.send(JSON.stringify({ type: "CloseStream" }));
				const late = setTimeout(ended.resolve, FINISH_MS);
				await ended.promise;
				clearTimeout(late);
			}
			settle();
			close();
			return heard();
		},
		close,
	};
	socket.addEventListener("message", (event) => {
		let frame: { type?: unknown; data?: unknown };
		try {
			frame = JSON.parse(String(event.data));
		} catch {
			return;
		}
		if (frame.type === "TranscriptText" && typeof frame.data === "string") interim = frame.data;
		else if (frame.type === "TranscriptEndpoint") settle();
		else if (frame.type === "TranscriptStreamEnd") ended.resolve();
		else if (frame.type === "TranscriptError" || frame.type === "error") {
			problem = "unreachable";
			ended.resolve();
		}
	});
	return new Promise((resolve) => {
		const late = setTimeout(() => {
			close();
			resolve(undefined);
		}, OPEN_MS);
		socket.addEventListener("open", () => {
			clearTimeout(late);
			touch();
			socket.send(JSON.stringify({ type: "KeepAlive" }));
			resolve(stream);
		});
		socket.addEventListener("close", () => {
			clearTimeout(late);
			// A close nobody asked for.
			if (!closed && !finishing) problem = "unreachable";
			ended.resolve();
			resolve(undefined);
		});
		socket.addEventListener("error", () => {
			clearTimeout(late);
			problem = "unreachable";
			ended.resolve();
			resolve(undefined);
		});
	});
}
