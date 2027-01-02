// Suggestions on the Ideas page in a real browser. It needs Chromium: CHROMIUM_BIN names it.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, skip, VIEW } from "../../tasks/test/page.ts";
import { IdeasReview } from "../contract.server.ts";
import { IdeasKind } from "../contract.ts";

test(
	"a person reads a suggestion, changes its text and accepts it, or keeps the ideas",
	{ skip, timeout: 180_000 },
	async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-ideas-suggestions-page-")));
		const page = await opened(dir, ["ideas"]);
		const { browser, server } = page;
		const press = async (selector: string) => {
			await browser.wait(`document.querySelector('${selector}:not([disabled])') !== null`);
			await browser.click(selector);
		};
		try {
			await asOwner(dir, page, async (_tasks, ctx) => {
				const thing = await server.host.root(async (root) => {
					const seeded = (await root.get(OneThing, { kind: IdeasKind.name })).thing;
					return until(seeded, (id) => id !== "", within("the ideas", root));
				}, context);
				const found = await ctx.get(IdeasKind.contract, { workspace: PI_WORKSPACE, thing: thing as never });
				const ideas = withTicks(found, "manage")!;
				const { idea: login } = await ideas.add({ title: "Fix login", text: "Fix it.", sources: [] }, ctx);
				const { idea: fetch } = await ideas.add(
					{ title: "Retry the fetch", text: "Retry it, and add a test.", sources: [] },
					ctx,
				);
				const { idea: old } = await ideas.add({ title: "Fix the quota", text: "Fix it.", sources: [] }, ctx);
				await server.host.root(async (root) => {
					const review = await root.get(IdeasReview, {});
					const quote = "for (let tries = 0; tries < 3; tries++) {";
					const evidence = [{ part: "Retry the fetch", source: "/home/ann/api", path: "src/fetch.ts", quote }];
					const common = { why: "The fetch is retried, and has no test.", evidence };
					const taken = await review.suggest(
						{
							suggestions: [
								{
									...common,
									kind: "done",
									ideas: [{ idea: login, revision: 1 }],
									keep: "",
									title: "",
									text: "",
									mark: "1",
								},
								{
									...common,
									kind: "trim",
									ideas: [{ idea: fetch, revision: 1 }],
									keep: fetch,
									title: "Test the retries",
									text: "Add a test for the retries.",
									mark: "2",
								},
								{
									kind: "obsolete",
									ideas: [{ idea: old, revision: 1 }],
									keep: "",
									title: "",
									text: "",
									why: "The quota was removed.",
									evidence: [
										{
											part: "No longer on main",
											source: "/home/ann/api",
											path: "quota/web.tsx",
											quote: "2027-01-01 Remove the quota",
										},
									],
									mark: "3",
								},
							],
							dry: false,
						},
						root,
					);
					assert.deepEqual(taken, [{ refused: "" }, { refused: "" }, { refused: "" }]);
					const questions = [
						{ question: "Which login?", options: ["The page's", "The agents'"] },
						{ question: "What is wrong with it?", options: [] },
					];
					assert.equal((await review.ask({ idea: login, revision: 1, questions }, root)).refused, "");
				}, context);
			});

			await page.open("/?app=natsume.ideas.app");
			await browser.wait('document.querySelectorAll("[data-ideas-suggestion]").length === 3');
			await looks(page, "/tmp/pi-ideas", "suggestions", VIEW as never);
			// Questions: an option fills the answer, which the person can go on writing.
			await press(`[data-ideas-question="Fix login"]`);
			await looks(page, "/tmp/pi-ideas", "questions", VIEW as never);
			assert.ok(await browser.evaluate('document.querySelector("[data-ideas-send-answers]").disabled'));
			await press("[data-ideas-option]");
			await browser.wait(`document.querySelector('[data-ideas-answer="0"]').value === "The page's"`);
			await press("[data-ideas-send-answers]");
			await browser.wait('document.querySelector("[data-ideas-questions]") === null');
			await browser.wait('document.querySelector("[data-ideas-asked]") === null');

			// About something that is gone: it is dropped.
			await press("[data-ideas-suggestion=obsolete]");
			await browser.wait('document.querySelector("[data-ideas-suggested]") !== null');
			const gone = await browser.text("[data-ideas-suggested]");
			assert.match(gone, /no longer has[\s\S]*Remove the quota[\s\S]*~\/api\/quota\/web\.tsx/);
			assert.match(gone, /can't record these titles again/);
			assert.equal((await browser.text("[data-ideas-accept]")).trim(), "Drop");
			await looks(page, "/tmp/pi-ideas", "suggested-obsolete", VIEW as never);
			await press("[data-ideas-accept]");
			await browser.wait('document.querySelector("[data-ideas-suggestion=obsolete]") === null');

			await press("[data-ideas-suggestion=trim]");
			await browser.wait('document.querySelector("[data-ideas-suggested]") !== null');
			assert.match(
				await browser.text("[data-ideas-evidence]"),
				/Retry the fetch[\s\S]*tries < 3[\s\S]*~\/api\/src\/fetch\.ts/,
			);
			await looks(page, "/tmp/pi-ideas", "suggested-trim", VIEW as never);
			await browser.type("[data-ideas-suggested-text]", " And the timeout.");
			await press("[data-ideas-accept]");
			await browser.wait('document.querySelector("[data-ideas-suggested]") === null');
			await browser.wait(`document.querySelector('[data-ideas-row="Test the retries"]') !== null`);
			await browser.wait('document.activeElement?.innerText.includes("Ideas")');
			await press('[data-ideas-row="Test the retries"]');
			await browser.wait('document.querySelector("[data-ideas-prompt]") !== null');
			const prompt = await browser.text("[data-ideas-prompt]");
			assert.match(prompt, /A model wrote its text anew/);
			assert.match(prompt, /Add a test for the retries\. And the timeout\./);

			// Kept as is, the suggestion goes and the idea stays.
			await page.open("/?app=natsume.ideas.app");
			await press("[data-ideas-suggestion=done]");
			await press("[data-ideas-decline]");
			await browser.wait('document.querySelector("[data-ideas-suggestions]") === null');
			await browser.wait(`document.querySelector('[data-ideas-group] [data-ideas-row="Fix login"]') !== null`);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
