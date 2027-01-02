// What calls for a person in a chat: a question of Pi's as one amber card, its answers a finger high, and one quiet line
// once it is over; a failure said once. ASKS_SHOTS keeps pictures. Skipped without PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	PHONE,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { DetailLevel } from "../detail.ts";
import { open, sized } from "./pi.ts";
import { together } from "./together.ts";

const { it, run } = together("What calls for a person", 2);

const CARD = '[data-transcript-entry] > [class*="_request_card_card"]';
/** Its arguments are no JSON, so the test's model fails on it. */
const BROKEN = "\u0001call bash {";

async function withScript(viewport: Viewport, script: readonly string[]) {
	const { page, say } = await open(viewport);
	const { server } = page;
	const session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const provider = await testModelProvider(
			server,
			{ workspace: pi, by: page.as, name: "Scripted", script },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: page.as.person } as const;
		return (
			await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: pi, name: "The cluster", input: { model }, by },
				ctx,
			)
		).workspace;
	}, context);
	await page.open(`/at/w/${session}?app=${CodingApp}`);
	return { page, say };
}

for (const viewport of [PHONE, DESKTOP]) {
	it(
		`has a question in amber, and in one line once it is answered, on ${sized(viewport)}`,
		{
			skip: BROWSER_SKIP,
		},
		async () => {
			const code = `return await tools.pi__things__workspace__ask({ question: "Which region should the new cluster start in, so that most customers are close to it, also those in the north?", choices: ["Frankfurt", "Stockholm"], why: "Frankfurt is cheaper." });`;
			const { page, say } = await withScript(viewport, [callAnswer("codemode", { code }), "I asked."]);
			const { browser, server } = page;
			const shot = async (name: string) => {
				if (process.env.ASKS_SHOTS !== undefined)
					await browser.screenshot(`${process.env.ASKS_SHOTS}/${name}-${sized(viewport).replace(" ", "-")}.png`);
			};
			try {
				await say("Where do we begin?");
				await browser.wait(`document.querySelector('${CARD} button') !== null`);
				const card = await browser.evaluate<{
					ground: string;
					label: number;
					rows: number[];
					title: string[];
				}>(`(() => {
				const card = document.querySelector('${CARD}');
				return {
					ground: getComputedStyle(card).backgroundColor,
					label: card.querySelector('[class*="_request_card_label"]').getClientRects().length,
					rows: [...card.querySelectorAll("label")].map((each) => each.getBoundingClientRect().height),
					title: [getComputedStyle(card.querySelector("h3")).fontWeight],
				};
			})()`);
				assert.doesNotMatch(card.ground, /, 0\)$|transparent/, "it has the tint of what waits");
				assert.equal(card.label, 0, "no word for what is plain");
				assert.deepEqual(card.title, ["500"]);
				for (const high of card.rows) assert.ok(high >= (viewport === PHONE ? 44 : 28), `${high} high`);
				await shot("waits");

				await browser.evaluate(`document.querySelector('${CARD} [data-coding-answer="Stockholm"]').click()`);
				await browser.wait(`document.querySelector('${CARD} button[type=submit]:not([data-disabled])') !== null`);
				await browser.click(`${CARD} button[type=submit]`);
				await browser.wait(`document.querySelector('${CARD} [data-request-settled]') !== null`);
				const line = await browser.evaluate<{
					high: number;
					past: number;
					middles: number[];
					says: string;
				}>(`(() => {
				const card = document.querySelector('${CARD}');
				const how = card.querySelector("[data-request-settled]");
				const middle = (each) => { const box = each.getBoundingClientRect(); return box.top + box.height / 2; };
				return {
					high: card.getBoundingClientRect().height,
					past: how.getBoundingClientRect().right - card.getBoundingClientRect().right,
					middles: [card.querySelector("svg"), card.querySelector("h3"), how].map(middle),
					says: how.innerText,
				};
			})()`);
				assert.equal(line.high, 28);
				assert.ok(line.past <= 0.5, `${line.past} past the line's end`);
				assert.ok(
					Math.max(...line.middles) - Math.min(...line.middles) <= 0.5,
					`middles ${line.middles.join(", ")}`,
				);
				assert.match(line.says, /Stockholm/);
				await shot("answered");

				// With every step shown it is Pi's card again, all of it.
				await (await server.client(page.as, context)).root(async (ctx) => {
					await (await ctx.get(MyPreferences, { key: DetailLevel.name })).set(
						{ version: DetailLevel.version, value: 4 },
						ctx,
					);
				}, context);
				await browser.wait(`document.querySelector('${CARD}').getBoundingClientRect().height > 80`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		},
	);
}

it("says a failure once", { skip: BROWSER_SKIP }, async () => {
	const { page, say } = await withScript(PHONE, [BROKEN]);
	const { browser } = page;
	try {
		await say("Move the receipts");
		await browser.wait(`document.querySelector('[data-row-key^="rf:"]') !== null`);
		const notices = await browser.evaluate<string[]>(
			`[...document.querySelectorAll('[data-transcript] [data-notice="negative"]')].filter((each) => each.checkVisibility()).map((each) => each.innerText)`,
		);
		assert.equal(notices.length, 1, notices.join(" / "));
		assert.match(notices[0] as string, /JSON/, "with why");
		if (process.env.ASKS_SHOTS !== undefined) await browser.screenshot(`${process.env.ASKS_SHOTS}/failed.png`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

run();
