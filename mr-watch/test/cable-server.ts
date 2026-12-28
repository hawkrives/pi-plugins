// Stands in for GitLab's websocket in the tests: just enough of the protocol, on this device only.

import { createHash } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export type Connection = {
	headers: IncomingHttpHeaders;
	/** The commands the client sent. */
	received: { command: string; identifier: string }[];
	say(message: object): void;
	drop(): void;
};

function frame(text: string): Buffer {
	const body = Buffer.from(text);
	const head =
		body.length < 126
			? Buffer.from([0x81, body.length])
			: Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
	return Buffer.concat([head, body]);
}

/** Reads the client's masked text frames as they come. */
function reader(heard: (text: string) => void) {
	let buffer = Buffer.alloc(0);
	return (data: Buffer) => {
		buffer = Buffer.concat([buffer, data]);
		for (;;) {
			if (buffer.length < 2) return;
			let length = buffer[1]! & 127;
			let at = 2;
			if (length === 126) {
				if (buffer.length < 4) return;
				length = buffer.readUInt16BE(2);
				at = 4;
			}
			if (buffer.length < at + 4 + length) return;
			const mask = buffer.subarray(at, at + 4);
			const body = buffer.subarray(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i % 4]!);
			if ((buffer[0]! & 15) === 1) heard(Buffer.from(body).toString());
			buffer = buffer.subarray(at + 4 + length);
		}
	};
}

export async function cableServer() {
	const connections: Connection[] = [];
	const sockets = new Set<Duplex>();
	const server = createServer();
	server.on("upgrade", (request, socket) => {
		const accept = createHash("sha1")
			.update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
			.digest("base64");
		socket.write(
			`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
		);
		sockets.add(socket);
		const connection: Connection = {
			headers: request.headers,
			received: [],
			say: (message) => socket.write(frame(JSON.stringify(message))),
			drop: () => socket.destroy(),
		};
		socket.on(
			"data",
			reader((text) => connection.received.push(JSON.parse(text))),
		);
		socket.on("error", () => {});
		connections.push(connection);
		connection.say({ type: "welcome" });
	});
	await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
	return {
		url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/-/cable`,
		connections,
		close: () => {
			for (const socket of sockets) socket.destroy();
			server.close();
		},
	};
}
