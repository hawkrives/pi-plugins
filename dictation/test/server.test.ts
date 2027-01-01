import assert from "node:assert/strict";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind } from "../contract.ts";
import { FLOW } from "../flows.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

async function installed(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-dictation-"));
	await cp(ROOT, dir, { recursive: true, verbatimSymlinks: true });
	return dir;
}

/** The speech service: one segment heard per audio frame, and the stream's end on CloseStream. */
class FakeSpeech extends EventTarget {
	static asked: { url: string; auth: string | undefined }[] = [];
	readyState = 0;
	constructor(url: string, init: { headers: Record<string, string> }) {
		super();
		FakeSpeech.asked.push({ url, auth: init.headers.Authorization });
		setImmediate(() => {
			this.readyState = 1;
			this.dispatchEvent(new Event("open"));
		});
	}
	say(frame: object) {
		this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
	}
	send(data: string | Uint8Array) {
		if (typeof data !== "string") {
			this.say({ type: "TranscriptText", data: `heard ${data.length}` });
			this.say({ type: "TranscriptEndpoint" });
		} else if (data.includes("CloseStream")) {
			setImmediate(() => this.say({ type: "TranscriptStreamEnd" }));
		}
	}
	close() {
		this.readyState = 3;
	}
}

test("sign in, dictate, sign out", { timeout: 60_000 }, async (t) => {
	const Real = globalThis.WebSocket;
	globalThis.WebSocket = new Proxy(Real, {
		construct: (_target, [url, init]: [string | URL, never]) =>
			String(url).includes("anthropic") ? new FakeSpeech(String(url), init) : new Real(url, init),
	});
	t.after(() => {
		globalThis.WebSocket = Real;
	});
	const k = await testServer({ plugins: [await installed()] }, context);
	try {
		await k.host.root(async (root) => {
			const vault = (await root.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", root));
		}, context);
		const ann = await owner(k, context);
		let board = "";
		await k.host.root(async (root) => {
			const seeded = (await root.get(OneThing, { kind: BoardKind.name })).thing;
			await until(seeded, (id) => id !== "", within("the board", root));
			board = seeded.value;
		}, context);
		const attempt = await k.host.root(async (root) => {
			const signIns = await root.get(CredentialSignIns, { person: ann.person });
			const credential = { type: "oauth" as const, access: "tok", refresh: "r", expires: Date.now() + 3_600_000 };
			return signIns.hold({ flow: FLOW as never, credential }, root);
		}, context);

		await (await k.client(ann, context)).root(async (ctx) => {
			const found = await ctx.get(BoardKind.contract, { workspace: PI_WORKSPACE, thing: board as never });
			const ref = withTicks(found, "manage")!;
			assert.equal((await ref.start({ language: "en" }, ctx)).problem, "signInAgain");
			await ref.signIn({ attempt }, ctx);
			const { id, problem } = await ref.start({ language: "en" }, ctx);
			assert.equal(problem, "");
			const audio = Buffer.alloc(8).toString("base64");
			assert.equal((await ref.send({ id, audio }, ctx)).text, "heard 8");
			await ref.send({ id, audio }, ctx);
			assert.deepEqual(await ref.finish({ id }, ctx), { text: "heard 8 heard 8", problem: "" });
			assert.equal((await ref.send({ id, audio }, ctx)).problem, "ended");
			assert.equal(FakeSpeech.asked.length, 1);
			const url = new URL(FakeSpeech.asked[0]!.url);
			assert.equal(url.pathname, "/api/ws/speech_to_text/voice_stream");
			assert.equal(url.searchParams.get("use_conversation_engine"), "true");
			assert.equal(FakeSpeech.asked[0]!.auth, "Bearer tok");
			await ref.signOut(ctx);
			await until(ref.status, (s) => !s.signedIn, within("signed out", ctx));
		}, context);
	} finally {
		await k.close(context);
	}
});
