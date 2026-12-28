// Web Push, as a push service takes it: the payload encrypted to the phone's keys (RFC 8291, `aes128gcm`, RFC 8188) and
// the request signed with this Pi's own key (VAPID, RFC 8292). Node's crypto only.

import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

/** A P-256 key pair: the public point uncompressed, both base64url. */
export type KeyPair = { readonly publicKey: string; readonly privateKey: string };

/** Where a phone is reached, as the browser's `PushSubscription.toJSON()` gives it. */
export type Subscription = { readonly endpoint: string; readonly p256dh: string; readonly auth: string };

export function newKeyPair(): KeyPair {
	const ecdh = createECDH("prime256v1");
	const publicKey = ecdh.generateKeys("base64url");
	return { publicKey, privateKey: ecdh.getPrivateKey("base64url") };
}

const hmac = (key: Buffer, ...data: (Buffer | string)[]): Buffer => {
	const mac = createHmac("sha256", key);
	for (const each of data) mac.update(each);
	return mac.digest();
};

/** HKDF's expand for one block: every key here is 32 bytes or fewer. */
const expand = (key: Buffer, info: string | Buffer, length: number): Buffer =>
	hmac(key, info, Buffer.from([1])).subarray(0, length);

/** `payload` as the phone's keys alone can read it. `salt` and `sender` are given only by the test. */
export function encrypt(
	payload: Buffer,
	to: Pick<Subscription, "p256dh" | "auth">,
	salt: Buffer = randomBytes(16),
	sender: KeyPair = newKeyPair(),
): Buffer {
	const ecdh = createECDH("prime256v1");
	ecdh.setPrivateKey(sender.privateKey, "base64url");
	const receiverKey = Buffer.from(to.p256dh, "base64url");
	const senderKey = Buffer.from(sender.publicKey, "base64url");
	const shared = ecdh.computeSecret(receiverKey);
	const info = Buffer.concat([Buffer.from("WebPush: info\0"), receiverKey, senderKey]);
	const input = expand(hmac(Buffer.from(to.auth, "base64url"), shared), info, 32);
	const pseudorandom = hmac(salt, input);
	const cipher = createCipheriv(
		"aes-128-gcm",
		expand(pseudorandom, "Content-Encoding: aes128gcm\0", 16),
		expand(pseudorandom, "Content-Encoding: nonce\0", 12),
	);
	// One record, so its delimiter is the last one's (2).
	const sealed = Buffer.concat([cipher.update(payload), cipher.update(Buffer.from([2])), cipher.final()]);
	const header = Buffer.alloc(5);
	header.writeUInt32BE(4096);
	header.writeUInt8(senderKey.length, 4);
	return Buffer.concat([salt, header, senderKey, sealed, cipher.getAuthTag()]);
}

/** The `Authorization` a push service at `endpoint` takes from the holder of `keys`; `subject` says who to reach. */
export function authorization(endpoint: string, keys: KeyPair, subject: string, now = Date.now()): string {
	const point = Buffer.from(keys.publicKey, "base64url");
	const key = createPrivateKey({
		format: "jwk",
		key: {
			kty: "EC",
			crv: "P-256",
			x: point.subarray(1, 33).toString("base64url"),
			y: point.subarray(33).toString("base64url"),
			d: keys.privateKey,
		},
	});
	const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
	const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject };
	const signed = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
	const signature = sign("sha256", Buffer.from(signed), { key, dsaEncoding: "ieee-p1363" });
	return `vapid t=${signed}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}

/** Sends `payload` to `to`; answers the push service's status (201: taken; 404 or 410: the phone is gone). */
export async function send(
	to: Subscription,
	payload: string,
	keys: KeyPair,
	subject: string,
	signal?: AbortSignal,
): Promise<number> {
	const response = await fetch(to.endpoint, {
		method: "POST",
		headers: {
			Authorization: authorization(to.endpoint, keys, subject),
			"Content-Encoding": "aes128gcm",
			"Content-Type": "application/octet-stream",
			TTL: "86400",
			Urgency: "high",
		},
		body: new Uint8Array(encrypt(Buffer.from(payload), to)),
		redirect: "error",
		signal: signal ?? AbortSignal.timeout(10_000),
	});
	await response.body?.cancel();
	return response.status;
}
