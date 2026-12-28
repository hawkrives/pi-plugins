// A stand-in for OpenRouter's two addresses: keys starting `api` are API keys, `mgmt` management keys, any other is
// refused. An API key is told the credit only when `tellsApiKeys`.

export type Stub = { tellsApiKeys: boolean; down: boolean; left: number; readonly asked: string[] };

export function openRouter(): Stub & { answer(url: string, key: string): Response } {
	return {
		tellsApiKeys: false,
		down: false,
		left: 3.42,
		asked: [],
		answer(url, key) {
			this.asked.push(`${url} ${key}`);
			if (this.down) return new Response("", { status: 503 });
			const management = key.startsWith("mgmt");
			if (!management && !key.startsWith("api")) return new Response("", { status: 401 });
			if (url.endsWith("/api/v1/key")) {
				const used = { usage_daily: 0.31, usage_weekly: 2.1, usage_monthly: 7.85 };
				const limit = { limit: 20, limit_remaining: 8, limit_reset: "weekly" };
				return Response.json({ data: { is_management_key: management, ...used, ...limit } });
			}
			if (!management && !this.tellsApiKeys) return new Response("", { status: 403 });
			return Response.json({ data: { total_credits: 100, total_usage: 100 - this.left } });
		},
	};
}

/** Answers the server's requests to OpenRouter from `stub`; any other request goes where it went. */
export function fetchFrom(stub: ReturnType<typeof openRouter>, real: typeof fetch): typeof fetch {
	return async (input, init) => {
		const url = String(input instanceof Request ? input.url : input);
		if (!url.startsWith("https://openrouter.ai/")) return real(input, init);
		return stub.answer(url, (new Headers(init?.headers).get("authorization") ?? "").slice("Bearer ".length));
	};
}
