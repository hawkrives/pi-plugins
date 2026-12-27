import assert from "node:assert/strict";
import { cp, mkdtemp } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { testServer } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const HOST = "pi.example.test";
const OWNER = "ann@example.com";

/** The plugin as a Pi installs it: its folder apart from the Pi Roam running it, which the build tells apart. */
async function installed(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-tailscale-"));
	await cp(ROOT, dir, { recursive: true, verbatimSymlinks: true });
	return dir;
}

test("only the owner on a listed device signs in", { timeout: 60_000 }, async () => {
	process.env.PI_TAILSCALE_OWNER = OWNER;
	process.env.PI_TAILSCALE_DEVICES = "17,42";
	const k = await testServer(
		{
			plugins: [await installed()],
			facets: [{ name: "test.host", facet: defineFacet((_host, self) => self.contribute(Http, { hosts: [HOST] })) }],
		},
		context,
	);
	/** `fetch` can't set `Host`. */
	const ask = (method: string, path: string, headers: Record<string, string>) =>
		new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
			const sent = request({ host: "127.0.0.1", port: k.port, method, path, headers }, (response) => {
				let body = "";
				response.setEncoding("utf8");
				response.on("data", (chunk) => {
					body += chunk;
				});
				response.on("end", () => resolve({ status: response.statusCode, body }));
			});
			sent.on("error", reject);
			sent.end();
		});
	const route = "/_pi-roam/sign-in/tailscale/";
	const login = "x-tailscale-user-loginname";
	const node = "x-tailscale-node";
	const ann = { host: HOST, [login]: OWNER, [node]: "nodeid:42" };
	const local = `127.0.0.1:${k.port}`;
	try {
		for (const method of ["GET", "POST"]) {
			assert.equal((await ask(method, route, { host: HOST })).status, 403, "no login");
			assert.equal((await ask(method, route, { ...ann, [login]: "bob@example.com" })).status, 403, "another's");
			assert.equal((await ask(method, route, { host: HOST, [login]: OWNER })).status, 403, "no device");
			assert.equal((await ask(method, route, { ...ann, [node]: "nodeid:4" })).status, 403, "another device");
			assert.equal((await ask(method, route, { ...ann, host: local })).status, 403, "not through tsnsrv");
		}
		const foreign = { ...ann, origin: "https://evil.example", "sec-fetch-site": "cross-site" };
		assert.equal((await ask("POST", route, foreign)).status, 403, "another site's page");

		assert.equal((await ask("GET", route, ann)).status, 200);
		const signedIn = await ask("POST", route, ann);
		assert.equal(signedIn.status, 200);
		const { token } = JSON.parse(signedIn.body) as { token: string };
		// Signing out takes a sign-in: the token is one.
		const out = { host: HOST, authorization: `Bearer ${token}` };
		assert.equal((await ask("POST", "/_pi-roam/sign-out", out)).status, 204);
		assert.equal((await ask("POST", "/_pi-roam/sign-out", out)).status, 401);
	} finally {
		await k.close(context);
	}
});
