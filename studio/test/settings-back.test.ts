// Settings are no dead end: from a page's, its session's and Pi's own, Back and the app's button lead to where the person was, and what was
// kept before that was so doesn't either. The menu of the page's tab opens whole. SETTINGS_SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { installedForFile } from "../../tasks/test/installed.ts";

const PLUGINS = await installedForFile(["studio"]);
const SHOTS = process.env.SETTINGS_SHOTS;

for (const viewport of [DESKTOP, PHONE])
	describe(`Settings, on ${viewport === PHONE ? "a phone" : "a desktop"}`, { skip: BROWSER_SKIP }, () => {
		it("lead back to where the person was", async () => {
			const page = await openPage({ plugins: [...PLUGINS, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
			const b = page.browser;
			const shot = async (name: string) => {
				if (SHOTS !== undefined)
					await b.screenshot(`${SHOTS}/${viewport === PHONE ? "phone" : "desktop"}-${name}.png`);
			};
			const press = async (selector: string) => {
				await b.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
				await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
			};
			const back = "[data-studio-back]";
			const shows = `document.querySelector("[data-html-widgets-view]") !== null && document.querySelector("${back}") === null`;
			try {
				const by = { kind: "person", person: page.as.person } as const;
				const { pi, session, thing } = await page.server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					const { workspace } = await makeWorkspace(
						things,
						SessionWorkspace,
						{ workspace: pi, name: "Kiln", input: {}, by },
						ctx,
					);
					const input = { html: "<h1>Plan</h1>" };
					const { thing } = await makeThing(things, WidgetKind, { workspace, name: "Plan", input, by }, ctx);
					return { pi, session: workspace, thing };
				}, context);
				// The page in a tab beside the chat, as Coding's address has it.
				const chat = targetPath([pi, session], { kind: "workspace", workspace: session });
				const tab = `${chat}/-/~thing/${thing}?app=pi.coding.app`;
				await page.open(tab);
				await b.wait(shows);
				if (viewport === DESKTOP) {
					const at = await b.box(`[data-pane-tab="thing:${thing}"]`);
					await b.evaluate(
						`window.said = []; new MutationObserver(() => { const menu = document.querySelector("[data-pane-menu]"); if (menu !== null) window.said.push(menu.innerText); }).observe(document.body, { childList: true, subtree: true }); 0`,
					);
					for (const type of ["mousePressed", "mouseReleased"])
						await b.call("Input.dispatchMouseEvent", {
							...{ type, x: at.x + 20, y: at.y + at.height / 2 },
							...{ button: "right", clickCount: 1 },
						});
					await b.wait(`window.said.length > 0`);
					assert.match(await b.evaluate<string>(`window.said[0]`), /Rename[\s\S]*Share[\s\S]*Close all/);
					await shot("menu");
					await b.evaluate(
						`[...document.querySelectorAll("[data-pane-menu] [role=menuitem]")].find((item) => /settings/i.test(item.innerText)).click()`,
					);
				} else {
					const settings = targetPath([pi, session], { kind: "thing", workspace: session, thing });
					await b.evaluate(
						`history.pushState(null, "", "${settings}/-/~settings?app=pi.coding.app"); dispatchEvent(new PopStateEvent("popstate")); 0`,
					);
				}
				await b.wait(`document.querySelector("${back}") !== null`);
				await shot("of-a-page");
				await press(back);
				await b.wait(shows);
				// Up and up by Pi's own links, to its own Settings.
				await b.evaluate(`history.back()`);
				await press("[data-things-settings-up]");
				await b.wait(`!location.pathname.includes("/t/")`);
				await press("[data-things-settings-up]");
				await b.wait(`document.title !== "" && document.querySelector("[data-things-settings-up]") === null`);
				await shot("pis-own");
				await press(back);
				await b.wait(shows);
				await b.evaluate(`history.back()`);
				await b.wait(`document.querySelector("${back}") !== null`);
				await press("[data-studio-app='pi.coding.app']");
				await b.wait(shows);
				assert.deepEqual(b.errors, []);
			} finally {
				await page.close(context);
			}
		});
	});
