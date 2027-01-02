// A session's row in the sidebar under a desktop's pointer, in a real browser.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; SHOTS=<folder> keeps pictures.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { installed } from "../../tasks/test/installed.ts";

/** Studio, and a plugin that has a sign for every session. */
async function withSigns(dir: string): Promise<string[]> {
	const [root] = (await installed(dir, ["studio"])) as [string];
	const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
	manifest.chord.plugins.push("signs");
	await writeFile(join(root, "package.json"), JSON.stringify(manifest));
	await mkdir(join(root, "signs"));
	await writeFile(
		join(root, "signs/plugin.json"),
		JSON.stringify({
			name: "test.signs",
			version: "0.1.0",
			title: "Signs",
			description: "A sign for every session.",
		}),
	);
	await writeFile(
		join(root, "signs/web.ts"),
		`import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, EditIcon } from "@earendil-works/pi-roam/v1/web";
import { sessionSign } from "../studio/session-sign.ts";
const sign = { Icon: EditIcon, says: "Its work is out" };
export default defineFacet((_host, self) => {
	self.contribute(Components, [sessionSign("test.signs", ({ children }) => children(sign))]);
});
`,
	);
	return [root];
}

test(
	"a session's row has its menu's button under the pointer, and keeps its sign",
	{ skip: BROWSER_SKIP },
	async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-studio-rail-"));
		const page = await openPage({ plugins: await withSigns(dir), as: owner, viewport: DESKTOP }, context);
		const { browser, server } = page;
		try {
			await page.open(`/?app=${CodingApp}`);
			await browser.wait(`document.querySelector("[data-studio-rail]") !== null`);
			const root = await browser.evaluate<WorkspaceId>(
				`document.querySelector("[data-studio-rail]").dataset.codingRail`,
			);
			const { workspace: session } = await server.host.root(async (ctx) => {
				const by = { kind: "person", person: page.as.person } as const;
				const input = { workspace: root, name: "Image row", input: {}, by };
				return makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx);
			}, context);
			const line = `[data-studio-rail] [class*="_rail_line"]:has([data-coding-row="${session}"])`;
			const point = (x: number, y: number) => browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
			const away = () => point(DESKTOP.width - 20, DESKTOP.height / 2);
			/** Whether a person sees the part of the row that `selector` finds. */
			const seen = (selector: string) =>
				`Boolean(document.querySelector(${JSON.stringify(`${line} ${selector}`)})?.checkVisibility({ opacityProperty: true, visibilityProperty: true }))`;
			const [menu, sign, time] = ["[data-coding-more]", "[data-studio-sign]", "[data-coding-session-time]"].map(
				seen,
			);
			const shot = async (name: string) => {
				if (process.env.SHOTS === undefined) return;
				for (const scheme of ["dark", "light"] as const) {
					await browser.colorScheme(scheme);
					await new Promise((drawn) => setTimeout(drawn, 400));
					await browser.screenshot(join(process.env.SHOTS, `${name}-${scheme}.png`));
				}
			};

			await browser.wait(`${sign} && ${time} && !${menu}`);
			await shot("rest");

			const { x, y, height } = await browser.box(line);
			await point(x + 60, y + height / 2);
			await browser.wait(`${menu} && ${sign} && !${time}`);
			await shot("pointed");

			// The menu stays with its row while the pointer is elsewhere, and the session goes away only once asked to.
			await browser.click(`${line} [data-coding-more]`);
			await browser.wait(
				`document.querySelector("[data-coding-menu] [data-coding-action='pi.coding.archive']") !== null`,
			);
			await away();
			await browser.wait(`${menu} && ${sign} && !${time}`);
			await shot("open");
			await browser.click("[data-coding-menu] [data-coding-action='pi.coding.archive']");
			await browser.wait(`document.querySelector(${JSON.stringify(line)}) === null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	},
);
