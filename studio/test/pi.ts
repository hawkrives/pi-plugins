// The Pi each browser test has to itself, and the words they share to go round in it.
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { TutorSpace } from "../../tutor/contract.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const PLUGINS = [at("../"), at("../../tutor/"), TEST_MODEL_PROVIDER];
export const TUTOR = "tung.tutor.app";
export const FIELD = "[data-composer-field] [contenteditable], [data-composer-field] textarea";
export const app = (id: string) => `[data-studio-app="${id}"]`;
export const sized = (viewport: Viewport) => (viewport === PHONE ? "a phone" : "a desktop");
export const card = (id: string) => `[data-studio-card="${id}"]`;

/** A Pi with a project, a session that slept off and one whose second answer the person hasn't seen. */
export async function open(viewport: Viewport, beside: readonly string[] = [], leaveOut = ["onboarding"]) {
	const page = await openPage(
		{ plugins: [...PLUGINS, ...beside], leaveOut, as: owner, viewport, colorScheme: "light" },
		context,
	);
	const { browser, server } = page;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const script = ["On it.", callAnswer("bash", { command: "sleep 2" }), "I need your **merchant id**."];
	const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	// Another's answers: a plugin's tool, whose call shows as a card.
	const card = [callAnswer("codemode", { code: "await tools.pi__control__plugins__apply({});" }), "Applied."];
	const other = await testModelProvider(
		server,
		{ workspace: pi, by: page.as, name: "Applier", script: card },
		context,
	);
	const made = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: page.as.person } as const;
		const input = { folder: "/tmp", model };
		const { workspace: shop } = await makeWorkspace(things, Project, { workspace: pi, name: "shop", input, by }, ctx);
		const session = async (workspace: WorkspaceId, name: string, own?: typeof model) => {
			const input = own === undefined ? {} : { model: own };
			return (await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace;
		};
		// Another app's place, with a session of its own in it: nobody's here but that app's.
		const { workspace: tutor } = await makeWorkspace(
			things,
			TutorSpace,
			{ workspace: pi, name: "Tutor", input: {}, by },
			ctx,
		);
		return {
			shop,
			tutor,
			lesson: await session(tutor, "System Programming"),
			applies: await session(shop, "Apply it", { ...model, provider: other }),
			quiet: await session(pi, "Compare desks"),
			asks: await session(shop, "Add Apple Pay"),
		};
	}, context);
	const say = async (text: string) => {
		await write(page);
		await browser.type(FIELD, text);
		// By its button: on a phone Enter is a new line.
		await browser.wait(`document.querySelector("[data-composer-send]:not([data-disabled], :disabled)") !== null`);
		await browser.click("[data-composer-send]");
	};
	await page.open(`/at/w/${made.asks}?app=${CodingApp}`);
	await say("Add Apple Pay");
	await browser.wait(`document.querySelector("[data-transcript]").textContent.includes("On it.")`);
	await say("Above the card form");
	await browser.wait(`document.querySelector('[data-studio-mood="working"], [data-mood="working"]') !== null`);
	return { page, made, say };
}

/** Has the message box open with the cursor in it: on a phone a press on the keyboard sign opens it. */
export async function write({ browser }: OpenedPage) {
	await browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
	const box = "[data-main-foot] [data-composer-field] [data-message]";
	const small = `document.querySelector('[data-studio-chat="rest"]') !== null`;
	await browser.wait(
		`document.querySelector("[data-studio-chat]") !== null || !matchMedia("(width < 48rem) and (pointer: coarse)").matches || document.querySelector(${JSON.stringify(box)}) === null`,
	);
	await browser.click((await browser.evaluate(small)) ? "[data-studio-write]" : FIELD);
}

/** Has the line under the message box, on a phone and outside Coding, or not, by its switch in Preferences, and goes back to the chat. */
export async function showLine({ browser, open }: Pick<OpenedPage, "browser" | "open">, shown = true) {
	const at = "[data-studio-line-shown]";
	const chat = await browser.evaluate<string>("location.pathname + location.search");
	await open("/?modal=pi.chrome.me/preferences");
	await browser.wait(`document.querySelector("${at}")?.ariaChecked === "${!shown}"`);
	// The page of preferences comes in, and what is set is there a moment later: pressed once both are.
	await new Promise((next) => setTimeout(next, 1_000));
	await browser.click(at);
	await browser.wait(`document.querySelector("${at}").ariaChecked === "${shown}"`);
	if (process.env.STUDIO_SHOTS !== undefined) await browser.screenshot(`${process.env.STUDIO_SHOTS}/preferences.png`);
	await open(chat);
	await browser.wait(
		`document.querySelector("[data-studio-chat]") !== null || !matchMedia("(width < 48rem)").matches`,
	);
}

export const appNow = (page: OpenedPage) =>
	page.browser.evaluate<string | null>(`new URLSearchParams(location.search).get("app")`);
export const shows = (page: OpenedPage, id: string) =>
	page.browser.wait(`location.pathname.includes("${id}") && location.search.includes("${CodingApp}")`);
/** The name of the session shown, where the bar has it. */
export const named = (page: OpenedPage, name: string) =>
	page.browser.wait(`document.querySelector("[data-studio-title]")?.textContent === ${JSON.stringify(name)}`);
export const isHome = (page: OpenedPage) => page.browser.wait(`document.querySelector("[data-studio-home]") !== null`);
