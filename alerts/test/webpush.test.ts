import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { test } from "node:test";
import { authorization, encrypt, newKeyPair } from "../webpush.ts";

// RFC 8291, section 5 and appendix A.
test("a payload is encrypted as the RFC's example", () => {
	const body = encrypt(
		Buffer.from("When I grow up, I want to be a watermelon"),
		{
			p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
			auth: "BTBZMqHH6r4Tts7J_aSIgg",
		},
		Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
		{
			publicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
			privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
		},
	);
	assert.equal(
		body.toString("base64url"),
		"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
	);
});

test("a request is signed for its service alone", () => {
	const keys = newKeyPair();
	const header = authorization("https://web.push.apple.com/abc", keys, "https://example.org", 1_000_000);
	const [, token, key] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
	assert.equal(key, keys.publicKey);
	const [head, claims, signature] = token!.split(".");
	assert.deepEqual(JSON.parse(Buffer.from(claims!, "base64url").toString()), {
		aud: "https://web.push.apple.com",
		exp: 1000 + 12 * 3600,
		sub: "https://example.org",
	});
	const point = Buffer.from(keys.publicKey, "base64url");
	const publicKey = createPublicKey({
		format: "jwk",
		key: {
			kty: "EC",
			crv: "P-256",
			x: point.subarray(1, 33).toString("base64url"),
			y: point.subarray(33).toString("base64url"),
		},
	});
	assert.ok(
		verify(
			"sha256",
			Buffer.from(`${head}.${claims}`),
			{ key: publicKey, dsaEncoding: "ieee-p1363" },
			Buffer.from(signature!, "base64url"),
		),
	);
});
