// Runs the scripts of `shell.ts` on a machine.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** What `script` prints on `env`'s machine. Rejects when it can't be run there. */
export async function run(env: ExecutionEnv, script: string, context: Context): Promise<string> {
	let printed = "";
	const ran = await env.exec(
		script,
		{
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") printed += text;
			},
		},
		context,
	);
	if (!ran.ok) throw ran.error;
	return printed;
}

/** Calls `ask` until it succeeds, `waitMs` after each failure; the first is told to `failed`. The answer calls it off. */
export function insist(ask: () => Promise<unknown>, failed: (error: unknown) => void, waitMs: number): () => void {
	let off = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const attempt = (first: boolean) =>
		void ask().catch((error) => {
			if (off) return;
			if (first) failed(error);
			timer = setTimeout(() => attempt(false), waitMs);
		});
	attempt(true);
	return () => {
		off = true;
		clearTimeout(timer);
	};
}
