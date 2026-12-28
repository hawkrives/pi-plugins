// A stand-in for Apple's push service and the phone behind it: it checks each request's signature and reads it with the
// phone's keys (RFC 8291), so a test sees what the phone would.

import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { newKeyPair } from "../webpush.ts";

export type Got = { readonly title: string; readonly body: string; readonly navigate: string };

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
const expand = (key: Buffer, info: Buffer, length: number) =>
	hmac(key, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

function signed(header: string): boolean {
	const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
	const [head, claims, signature] = token!.split(".");
	const point = Buffer.from(key!, "base64url");
	const x = point.subarray(1, 33).toString("base64url");
	const y = point.subarray(33).toString("base64url");
	return verify(
		"sha256",
		Buffer.from(`${head}.${claims}`),
		{ key: createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x, y } }), dsaEncoding: "ieee-p1363" },
		Buffer.from(signature!, "base64url"),
	);
}

async function body(request: IncomingMessage): Promise<Buffer> {
	const parts: Buffer[] = [];
	for await (const part of request) parts.push(part as Buffer);
	return Buffer.concat(parts);
}

export async function pushService() {
	const phone = newKeyPair();
	const auth = randomBytes(16);
	const ecdh = createECDH("prime256v1");
	ecdh.setPrivateKey(phone.privateKey, "base64url");
	const read = (sealed: Buffer): string => {
		const salt = sealed.subarray(0, 16);
		const sender = sealed.subarray(21, 21 + sealed.readUInt8(20));
		const rest = sealed.subarray(21 + sender.length);
		const info = Buffer.concat([Buffer.from("WebPush: info\0"), Buffer.from(phone.publicKey, "base64url"), sender]);
		const input = expand(hmac(auth, ecdh.computeSecret(sender)), info, 32);
		const key = hmac(salt, input);
		const decipher = createDecipheriv(
			"aes-128-gcm",
			expand(key, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
			expand(key, Buffer.from("Content-Encoding: nonce\0"), 12),
		);
		decipher.setAuthTag(rest.subarray(-16));
		const plain = Buffer.concat([decipher.update(rest.subarray(0, -16)), decipher.final()]);
		return plain.subarray(0, -1).toString();
	};
	/** What arrived, and the status each next request is answered with (201 once they run out). */
	const got: Got[] = [];
	const answers: number[] = [];
	const server = createServer(async (request, response) => {
		const sealed = await body(request);
		const status = answers.shift() ?? 201;
		if (status === 201) {
			assert.ok(signed(String(request.headers.authorization)), "signed");
			const message = JSON.parse(read(sealed));
			assert.equal(message.web_push, 8030);
			got.push(message.notification);
		}
		response.writeHead(status).end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as { port: number };
	return {
		got,
		answers,
		device: {
			endpoint: `http://127.0.0.1:${port}/device`,
			p256dh: phone.publicKey,
			auth: auth.toString("base64url"),
			origin: "https://pi.example",
			label: "iPhone",
		},
		close: () => server.close(),
	};
}
