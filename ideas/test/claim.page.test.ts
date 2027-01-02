// A claimed idea on the Ideas page, in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type SessionId,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, ids, within } from "@earendil-works/pi-roam/v1/testing";
import { archive } from "../../shared/archive.ts";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, provider, skip, VIEW } from "../../tasks/test/page.ts";
import { conversationOf } from "../../tasks/test/sessions.ts";
import { IdeasKind } from "../contract.ts";

test("a person sees who claimed an idea, releases it, and starts only then", { skip, timeout: 180_000 }, async () => {
	const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-claim-page-")));
	const page = await opened(dir, ["ideas"]);
	const { browser, server } = page;
	const has = (selector: string) => browser.wait(`document.querySelector('${selector}') !== null`);
	const lacks = (selector: string) => browser.wait(`document.querySelector('${selector}') === null`);
	try {
		const claim = callAnswer("codemode", {
			code: `const { ideas } = await tools.natsume__ideas__ideas__list({ repos: [] });
				return await tools.natsume__ideas__ideas__claim({ idea: ideas[0].idea });`,
		});
		const made = await provider(page, [claim, "Claimed it.", claim, "Claimed it again."], "Boss");
		let session = "" as SessionId;
		let again = async () => {};
		await asOwner(dir, page, async (tasks, ctx) => {
			const thing = await server.host.root(async (root) => {
				const seeded = (await root.get(OneThing, { kind: IdeasKind.name })).thing;
				return until(seeded, (id) => id !== "", within("the ideas", root));
			}, context);
			const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
			await withTicks(found, "manage")!.add({ title: "Retry the fetch", text: "Retry it.", sources: [] }, ctx);
			session = (await tasks.create({ name: "Upgrade", prompt: "", sources: [] }, ctx)).session as SessionId;
			const model = { provider: made, model: ids.model("faux-1"), thinking: "off" } as const;
			const feed = withTicks(await conversationOf(session, ctx, model), "send")!;
			await feed.submit({ parts: ["Work on it."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});
		again = async () => {
			await (await server.client(page.as, context)).root(async (ctx) => {
				const feed = withTicks(await conversationOf(session, ctx), "send")!;
				await feed.submit({ parts: ["Again."], whenBusy: "steer", requestId: uuidv7() }, ctx);
			}, context);
		};

		const row = '[data-ideas-row="Retry the fetch"]';
		await page.open("/?app=natsume.ideas.app");
		await browser.wait(`document.querySelector('${row}')?.innerText.includes("Claimed by Upgrade")`);
		await looks(page, "/tmp/pi-ideas", "claimed-list", VIEW);
		await browser.click(row);
		await has("[data-ideas-claim]");
		assert.match(await browser.text("[data-ideas-claim]"), /Claimed by Upgrade/);
		await has("[data-ideas-open-claim]");
		await lacks("[data-ideas-start]");
		await looks(page, "/tmp/pi-ideas", "claimed", VIEW);

		// Released: Start is there, and has the focus that Release had.
		await browser.click("[data-ideas-release]");
		await lacks("[data-ideas-claim]");
		await has("[data-ideas-start]:not([disabled])");
		await browser.wait('document.activeElement?.matches("[data-ideas-start]")');

		// Claimed again while it is on screen; then that session is archived, and the claim with it.
		await again();
		await has("[data-ideas-claim]");
		await server.host.root((root) => archive(session, root), context);
		await lacks("[data-ideas-claim]");
		await has("[data-ideas-start]");
		await browser.wait(`!document.querySelector('${row}').innerText.includes("Claimed")`);
	} finally {
		await page.close(context);
		await rm(dir, { recursive: true, force: true });
	}
});
