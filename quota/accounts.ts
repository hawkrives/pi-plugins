// Reading a service's usage with its stored sign-in, a Claude one refreshed first when it expired.

import type { Context, Provider } from "@earendil-works/pi-roam/v1";
import type { Service } from "./contract.ts";
import { readClaude, readCopilot, type Usage, UsageError } from "./usage.ts";

export type OAuth = {
	readonly type: "oauth";
	readonly access: string;
	readonly refresh: string;
	readonly expires: number;
	readonly enterpriseUrl?: string;
};

export async function readUsage(
	service: Service,
	credential: OAuth,
	/** pi-ai's Anthropic provider, for its refresh. */
	anthropic: () => Promise<Provider>,
	save: (next: OAuth) => Promise<void>,
	context: Context,
): Promise<Usage> {
	// Copilot's quota takes the GitHub token, which doesn't expire.
	if (service === "copilot") return readCopilot(credential.refresh, credential.enterpriseUrl);
	let current = credential;
	if (current.expires <= Date.now()) {
		const oauth = (await anthropic()).auth.oauth!;
		let next: OAuth;
		try {
			const signal = context.abortSignal ?? AbortSignal.timeout(30_000);
			next = (await oauth.refresh(current, signal)) as OAuth;
		} catch {
			// pi-ai tells a refused refresh and a network failure alike.
			throw new UsageError("signInAgain");
		}
		// The old refresh token is spent: keep the new one before anything can fail.
		await save(next);
		current = next;
	}
	return readClaude(current.access);
}
