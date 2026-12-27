// The `tailscale` sign-in provider: `GET /` says whether tsnsrv names the owner, `POST /` signs them in. The signed-out
// page's script (`signed-out.ts`) asks both. See README.md for what the header is worth.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, PageHeadScripts, People } from "@earendil-works/pi-roam/v1/server";
import { SignInFlow, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { messages } from "./messages.ts";
import { tailscalePlugin } from "./plugin.ts";
import { signedOutScript } from "./signed-out.ts";

/** The provider's name, and so its routes' prefix (`/_pi-roam/sign-in/tailscale/`). */
const PROVIDER = "tailscale";

const REFUSED = { kind: "error", status: 403 } as const;

export default defineFacet((host) => {
	const owner = process.env.PI_TAILSCALE_OWNER;
	// As tsnsrv writes a device's id.
	const devices = new Set((process.env.PI_TAILSCALE_DEVICES?.match(/\d+/g) ?? []).map((id) => `nodeid:${id}`));
	if (owner === undefined || owner === "" || devices.size === 0) return;
	/**
	 * Whether tsnsrv says the owner is asking, on a device of theirs that is let in. The login alone is not enough: every
	 * program on every machine logged in as the owner has it. Its requests name the public host, never localhost.
	 */
	const isOwner = ({ provenance, headers }: HttpRequest) =>
		provenance.kind === "remote" &&
		headers.get("x-tailscale-user-loginname") === owner &&
		devices.has(headers.get("x-tailscale-node") ?? "");
	contribute(host, tailscalePlugin.id("provider"), (self) => {
		self.contribute(PageHeadScripts, { source: signedOutScript(messages("signIn")), when: "signedOut" });
		self.contribute(SignInProviders, {
			name: PROVIDER,
			title: messages.message("title"),
			routes: {
				"GET /": async (request) => (isOwner(request) ? { kind: "json", value: null } : REFUSED),
				"POST /": async (request, ctx) => {
					if (!isOwner(request)) return REFUSED;
					const { person, name } = await (await ctx.get(People, {})).owner({}, ctx);
					const flow = await ctx.get(SignInFlow, {});
					await flow.identify({ provider: PROVIDER, subject: owner, person }, ctx);
					const done = await flow.complete(
						{
							provider: PROVIDER,
							subject: owner,
							name,
							makes: "none",
							label: labelOf(request.headers.get("user-agent") ?? ""),
							kind: "browser",
						},
						ctx,
					);
					return done.kind === "signed-in" ? { kind: "json", value: { token: done.issued.token } } : REFUSED;
				},
			},
		});
	});
});

/** What the list of sign-ins calls this one: the device's system, as its browser says. */
function labelOf(userAgent: string): string {
	return /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(userAgent)?.[0].replace("Macintosh", "Mac") ?? "";
}
