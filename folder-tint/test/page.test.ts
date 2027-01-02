// The tint in a real browser. It needs Chromium: CHROMIUM_BIN names it, and without one the test is skipped.

import assert from "node:assert/strict";
import { mkdirSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { clone } from "../../tasks/test/clones.ts";
import { looks } from "../../tasks/test/looks.ts";
import { asOwner, opened, skip, VIEW } from "../../tasks/test/page.ts";
import { hueOf, huesOf } from "../hue.ts";

const MIX = 'document.documentElement.style.getPropertyValue("--folder-tint-mix")';
/** The hues of the gradient around the panes, from top to bottom. */
const GROUND = `[...document.documentElement.style.getPropertyValue("--folder-tint-gradient")
	.matchAll(/light-dark\\(oklch\\(0.7 0.2 ([\\d.e-]+)\\)/g)].map(([, hue]) => Number(hue))`;
/** The gradient as the browser takes it, where the page draws it. */
const DRAWN = 'getComputedStyle(document.querySelector("[data-frame]")).backgroundImage';

/** Whether a pane has the panes' colour, not the ground's under it. */
const PANE_COVERS = `(() => {
	const pane = document.querySelector("[data-pane-body]");
	const probe = pane.appendChild(document.createElement("i"));
	probe.style.color = "var(--semantic-color-background-canvas)";
	const covers = getComputedStyle(pane).backgroundColor === getComputedStyle(probe).color;
	probe.remove();
	return covers;
})()`;

/** Whether the browser's own bar over the page has the page's colour. */
const BAR_FOLLOWS = `document.querySelector("meta[name=theme-color]").content ===
	getComputedStyle(document.documentElement).backgroundColor`;

/** The contrast of the two text colours with each background they stand on, the lowest over the whole wheel. */
const CONTRAST = `(() => {
	const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
	const probe = document.body.appendChild(document.createElement("i"));
	const light = (token) => {
		probe.style.color = "var(" + token + ")";
		canvas.fillStyle = getComputedStyle(probe).color;
		canvas.fillRect(0, 0, 1, 1);
		const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((byte) => {
			const part = byte / 255;
			return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const root = document.documentElement;
	const grounds = ["canvas", "surface", "fill-secondary"].map((name) => "--semantic-color-background-" + name);
	// The plugin gives it a value without Studio too.
	grounds.push("--studio-ground");
	const names = ["--folder-tint-mix", "--folder-tint-first"];
	const before = names.map((name) => root.style.getPropertyValue(name));
	let lowest = 21;
	for (let hue = 0; hue < 360; hue += 15) {
		for (const [at, name] of names.entries())
			root.style.setProperty(name, before[at].replaceAll(/[\\d.e-]+\\)(?=[,)])/g, hue + ")"));
		for (const ground of grounds)
			for (const text of ["primary", "secondary"]) {
				const [a, b] = [light(ground), light("--semantic-color-text-" + text)];
				lowest = Math.min(lowest, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
			}
	}
	for (const [at, name] of names.entries()) root.style.setProperty(name, before[at]);
	probe.remove();
	return lowest;
})()`;

for (const [look, more] of [["pi", []] as const, ["studio", ["studio"]] as const]) {
	test(`tints a session in its folders' colour (${look})`, { skip, timeout: 180_000 }, async () => {
		const dir = realpathSync(await mkdtemp(join(tmpdir(), "pi-folder-tint-")));
		const page = await opened(dir, ["folder-tint", ...more]);
		const { browser, server } = page;
		const background = () => browser.evaluate<string>("getComputedStyle(document.body).backgroundColor");
		const tinted = async (folders: string[]) => {
			await browser.wait(`${MIX}.includes(${JSON.stringify(` ${hueOf(folders)})`)})`);
			const hues = huesOf(folders);
			assert.deepEqual(await browser.evaluate(GROUND), hues.length === 1 ? [...hues, ...hues] : hues);
			assert.match(await browser.evaluate(DRAWN), /^linear-gradient/);
		};
		try {
			const [api, web] = ["api", "web"].map((name) => clone(dir, name)) as [string, string];
			const sessions: Record<string, string> = {};
			await asOwner(dir, page, async (tasks, ctx) => {
				for (const [name, sources] of Object.entries({ One: [api], Both: [api, web], Turned: [web, api] }))
					sessions[name] = (await tasks.create({ name, prompt: "", sources }, ctx)).session;
			});
			mkdirSync(join(dir, "elsewhere/web"), { recursive: true });
			await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				const by = { kind: "person", person: page.as.person } as const;
				const input = { folder: join(dir, "elsewhere/web") };
				const project = await makeWorkspace(things, Project, { workspace: pi, name: "Web", input, by }, ctx);
				const place = { workspace: project.workspace, name: "No task", input: {}, by };
				sessions.Plain = (await makeWorkspace(things, SessionWorkspace, place, ctx)).workspace;
				const scratch = { workspace: pi, name: "Scratch", input: {}, by };
				sessions.Scratch = (await makeWorkspace(things, SessionWorkspace, scratch, ctx)).workspace;
			}, context);
			/** Goes to a session from where the page is, as a press in the sidebar does. */
			const show = (name: string) => browser.click(`[data-coding-item="${sessions[name]}"] a`);

			await page.open("/?app=pi.coding.app");
			await browser.wait(`document.querySelector('[data-coding-item="${sessions.Scratch}"]') !== null`);
			await browser.colorScheme("light");
			assert.equal(await browser.evaluate(MIX), "");

			const seen = new Set<string>();
			for (const [name, folders] of Object.entries({
				One: ["api"],
				Both: ["api", "web"],
				Turned: ["web", "api"],
				Plain: ["web"],
			})) {
				await page.open(`/at/w/${sessions[name]}`);
				await tinted(folders);
				seen.add(await browser.evaluate<string>(DRAWN));
				await browser.wait('document.querySelector("[data-pane-body]") !== null');
				assert.ok(await browser.evaluate<boolean>(PANE_COVERS), "the ground doesn't show through a pane");
				if (look === "studio") await browser.wait(BAR_FOLLOWS);
				await looks(page, "/tmp/pi-folder-tint", `${look}-${name}`, VIEW);
			}
			// The two tasks in both repositories look alike, whichever came first.
			assert.equal(seen.size, 3, `each set of folders its own colours: ${[...seen].join("; ")}`);
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				const lowest = await browser.evaluate<number>(CONTRAST);
				assert.ok(lowest >= 4.5, `text reads on every hue (${scheme}): ${lowest}`);
			}

			// A theme sets its colours on the root element: the tint goes over them.
			const before = await background();
			const canvas = (value: string) =>
				browser.evaluate(
					`for (const token of ["--semantic-color-background-canvas", "--studio-ground"])
						document.documentElement.style.setProperty(token, ${JSON.stringify(value)})`,
				);
			await canvas("rgb(0 80 0)");
			const themed = await background();
			assert.notEqual(themed, before);
			assert.notEqual(themed, "rgb(0, 80, 0)");
			await canvas("");

			await show("Scratch");
			await browser.wait(`${MIX} === ""`);
			if (look === "studio") await browser.wait(BAR_FOLLOWS);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
}
