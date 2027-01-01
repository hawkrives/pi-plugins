// What a person is asked.

import { type Ctx, type PiRoamPrincipal, RequestInbox, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";

/** The next request the person is asked, once it is there. */
export async function asked(ctx: Ctx<PiRoamPrincipal>) {
	const inbox = await ctx.get(RequestInbox, {});
	const watching = await inbox.revision.watch(ctx);
	try {
		for (;;) {
			const revision = inbox.revision.value;
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) return row.request;
			await until(inbox.revision, (now) => now !== revision, within("a request", ctx));
		}
	} finally {
		await watching.stop();
	}
}
