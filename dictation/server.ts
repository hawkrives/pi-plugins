// The board on the server: the token in Secrets, the running dictations in memory.

import { defineFacet, invalid, obj, str, type ThingId } from "@earendil-works/pi-roam/v1";
import { admitOwner, OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { ModelProviderTypes } from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { BoardKind, DictationHome, Status } from "./contract.ts";
import { FLOW } from "./flows.ts";
import { dictationPlugin } from "./plugin.ts";
import { openStream, type Stream } from "./stream.ts";

type OAuth = { readonly type: "oauth"; readonly access: string; readonly refresh: string; readonly expires: number };

/** The secret's id (`""`: signed out). */
const Token = dictationPlugin.thingValue(BoardKind, "token", {
	version: 1,
	schema: obj({ token: str() }),
	empty: { token: "" },
});

const StatusValue = dictationPlugin.thingValue(BoardKind, "status", {
	version: 1,
	schema: Status,
	empty: { signedIn: false },
});

/** Sign-in changes and refreshes run one at a time: a Claude refresh token works once. */
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(run: () => Promise<T>): Promise<T> {
	const next = queue.then(run, run);
	queue = next.catch(() => undefined);
	return next;
}

/** Running dictations, by id, each of one board. */
const streams = new Map<string, { readonly thing: ThingId; readonly stream: Stream }>();

export default defineFacet((host) => {
	thingServer(host, BoardKind, {
		values: [StatusValue, Token],
		implement: ({ thing, caller, self }) => {
			const status = StatusValue.at(self, thing);
			const stored = Token.at(self, thing);
			const providers = self.registry(ModelProviderTypes);
			const oauth = async () => {
				const type = [...providers.value.values()].find(({ value }) => value.providerType === "anthropic");
				if (type === undefined) throw new Error("dictation: pi.providers has no Anthropic");
				return (await type.value.load()).auth.oauth!;
			};
			const stream = (id: string) => {
				const found = streams.get(id);
				return found?.thing === thing ? found.stream : undefined;
			};
			const ENDED = { text: "", problem: "ended" as const };

			const forget = async (ctx: Parameters<typeof stored.update>[1]) => {
				const { token } = stored.value.value;
				if (token === "") return;
				await status.update(() => ({ signedIn: false }), ctx);
				await stored.update(() => ({ token: "" }), ctx);
				await (await ctx.get(Secrets, {})).remove({ thing, token }, ctx);
			};

			return {
				status: () => status.value,
				signIn: ({ attempt }, ctx) =>
					queued(async () => {
						if (caller.kind !== "person") throw invalid("args", "dictation: only a person signs in");
						const saved = await saveSignInCredential(
							{ person: caller.person, attempt, flow: FLOW, thing, binding: "unbound" },
							(credential) => ({ value: credential, metadata: null }),
							ctx,
						);
						await forget(ctx);
						await stored.update(() => ({ token: saved.token }), ctx);
						await status.update(() => ({ signedIn: true }), ctx);
						return null;
					}),
				signOut: (ctx) =>
					queued(async () => {
						await forget(ctx);
						return null;
					}),
				start: async ({ language }, ctx) => {
					const access = await queued(async () => {
						const { token } = stored.value.value;
						if (token === "") return undefined;
						const secrets = await ctx.get(Secrets, {});
						const bytes = await secrets.get({ thing, token }, ctx);
						let credential = JSON.parse(new TextDecoder().decode(bytes)) as OAuth;
						bytes.fill(0);
						if (credential.expires <= Date.now() + 60_000) {
							try {
								const signal = ctx.abortSignal ?? AbortSignal.timeout(30_000);
								credential = (await (await oauth()).refresh(credential, signal)) as OAuth;
							} catch {
								return undefined;
							}
							// The old refresh token is spent: keep the new one before anything can fail.
							const value = new TextEncoder().encode(JSON.stringify(credential));
							await secrets.replace({ thing, token, value }, ctx);
						}
						return credential.access;
					});
					if (access === undefined) return { id: "", problem: "signInAgain" as const };
					const id = crypto.randomUUID();
					const opened = await openStream(access, language, () => streams.delete(id));
					if (opened === undefined) return { id: "", problem: "unreachable" as const };
					streams.set(id, { thing, stream: opened });
					return { id, problem: "" as const };
				},
				send: async ({ id, audio }) => {
					const running = stream(id);
					if (running === undefined) return ENDED;
					running.send(Buffer.from(audio, "base64"));
					return running.heard();
				},
				finish: async ({ id }) => (await stream(id)?.finish()) ?? ENDED,
			};
		},
	});

	host.serve(
		DictationHome,
		(_params, _principal, _admitted, self) => ({ board: self.get(OneThing, { kind: BoardKind.name }).thing }),
		{ admit: admitOwner },
	);
});
