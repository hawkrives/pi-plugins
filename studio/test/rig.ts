// A Pi with work in it, held open to look at: `node … test/rig.ts` starts a test server and a headless browser and takes
// orders over HTTP (RIG_PORT). Not a test.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	callsAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

// Tutor's place and its sessions, which are its own.
import { TutorSpace } from "../../tutor/contract.ts";
import { ANSWERS } from "../../visuals/test/answers.ts";
import { WIDE } from "./thread.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** Others of this folder to have beside it: `RIG_BESIDE=worktrees`. */
const beside = (process.env.RIG_BESIDE?.split(",") ?? []).map((name) => at(`../../${name}/`));
const guests = [at("../../tutor/"), at("../../replies/"), ...beside].filter((path) =>
	existsSync(`${path}/plugin.json`),
);
const self = process.env.RIG_BARE === undefined && existsSync(at("../plugin.json")) ? [at("../")] : [];

const PORT = Number(process.env.RIG_PORT ?? 4747);
// One for each rig: another one starting would take its files away.
const FOLDER = join(tmpdir(), `studio-rig-${PORT}`, "storefront");
await rm(join(FOLDER, ".."), { recursive: true, force: true });
await mkdir(`${FOLDER}/src/checkout`, { recursive: true });
await writeFile(
	`${FOLDER}/src/checkout/drawer.ts`,
	`import { animate } from "./motion";\n\n/** Opens the cart drawer and its backdrop in one frame. */\nexport function openDrawer(drawer: HTMLElement, backdrop: HTMLElement) {\n\trequestAnimationFrame(() => {\n\t\tbackdrop.dataset.open = "";\n\t\tanimate(drawer, { x: ["100%", 0] }, { duration: 0.32 });\n\t});\n}\n`,
);
await writeFile(`${FOLDER}/package.json`, `{ "name": "storefront", "scripts": { "test": "vitest" } }\n`);
await writeFile(`${FOLDER}/README.md`, "# Storefront\n\nThe shop.\n");
// A repository with something changed, for the Changes view.
const git = (...args: string[]) =>
	promisify(execFile)("git", ["-C", FOLDER, "-c", "user.name=Rig", "-c", "user.email=rig@example.com", ...args]);
await git("init", "-q");
await git("add", ".");
await git("commit", "-q", "--allow-empty", "-m", "The shop");
await writeFile(`${FOLDER}/README.md`, "# Storefront\n\nThe shop, with Apple Pay.\n");

const ANSWER = `The flicker comes from the backdrop, which paints **one frame** before the drawer does.

## What I changed

1. The backdrop and the drawer now start in the same frame.
2. Safari no longer drops the \`will-change\` hint.

\`\`\`ts
const open = () => {
	requestAnimationFrame(() => setShown(true));
};
\`\`\`

| Browser | Before | After |
| --- | --- | --- |
| Safari | 48 ms | 0 ms |
| Chrome | 16 ms | 0 ms |

> Worth checking on an older iPhone too.

Want me to [open a pull request](https://example.com)?`;

const page = await openPage(
	{
		plugins: [...self, ...guests, TEST_MODEL_PROVIDER],
		leaveOut: ["onboarding"],
		as: owner,
		viewport: { width: 1440, height: 900, phone: false },
		colorScheme: "light",
	},
	context,
);
const { browser, server } = page;
const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
const script = [
	"I'll start with how the drawer opens, then check the backdrop.",
	callAnswer("read", { path: "src/checkout/drawer.ts" }),
	callAnswer("bash", { command: "ls -la src/checkout && cat package.json" }),
	callAnswer("edit", {
		path: "src/checkout/drawer.ts",
		edits: [{ oldText: "duration: 0.32", newText: "duration: 0.24" }],
	}),
	ANSWER,
	"Opened. It is ready for your review.",
];
const provider = await testModelProvider(server, { workspace: pi, by: page.as, script: script.slice(1) }, context);
const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
const scripted = async (name: string, lines: readonly string[]) =>
	({
		provider: await testModelProvider(server, { workspace: pi, by: page.as, name, script: lines }, context),
		model: ids.model("faux-1"),
		thinking: "off",
	}) as const;
const busy = await scripted("Long", [
	callAnswer("bash", { command: "kubectl rollout status deploy/api -n eu-south; sleep 900" }),
	"Done.",
]);
const slow = await scripted("Slow", [
	"On it.",
	callAnswer("bash", { command: "sleep 6" }),
	"Apple Pay needs your merchant id before I can finish. It's in the Apple Developer account, under Identifiers. Paste it here and I'll wire it in.",
]);
// Replies asks for its suggestions with a request of its own, which gets the first answer: a list at its end.
const suggests = await scripted("Suggester", [
	`I looked at it. It would work here. ["Try it on my phone", "Commit these changes", "Make the tabs match the rest"]`,
]);
// Applies the plugins: what it did shows as a card in the conversation.
const maker = await scripted("Maker", [
	callAnswer("codemode", {
		code: "await tools.pi__control__plugins__apply({});",
	}),
	"Done.",
]);
// Two that ask a person: for Admin at their project, and a question with answers to press.
const asks = async (name: string, why: string) =>
	scripted(name, [
		callAnswer("codemode", {
			code: `const all = await tools.pi__things__workspace__workspaces({}); const at = all.find((each) => each.name === "storefront"); return await tools.pi__things__workspace__ask_elevation({ workspace: at.workspace, why: ${JSON.stringify(why)} });`,
		}),
		"I asked for it, and go on once you have answered.",
	]);
const asksFirst = await asks("Asks first", "To clean up the finished pieces of this project.");
const asksNext = await asks("Asks next", "To put the webhook's address into the project's settings.");
const wonders = await scripted("Wonders", [
	callAnswer("codemode", {
		code: `return await tools.pi__things__workspace__ask({ question: "Which region should the new cluster start in, so that most customers are close to it?", choices: ["Frankfurt", "Stockholm"], why: "Frankfurt is cheaper, Stockholm has room." });`,
	}),
	"I asked.",
]);
// Three said and answered before anyone looks: drawn answers of every kind, a model that fails, and a chat of 45 turns with
// work of every kind in it: several calls at once, one that fails, one with much to say.
const SAID = {
	drawn: ["Show me", [...ANSWERS, ...WIDE.flatMap(({ answers }) => answers ?? [])]],
	fails: [
		"Move the receipts to the new mail server",
		["The new server takes mail on port 587. I try it with one receipt first.", "\u0001call bash {"],
	],
	many: [
		"Go through the shop's open bugs",
		Array.from({ length: 45 }, (_, at) => [
			callsAnswer([
				{ tool: "read", args: { path: "src/checkout/drawer.ts" } },
				{ tool: "bash", args: { command: "for n in $(seq 300); do echo line $n of a long log; done" } },
				{ tool: "bash", args: { command: "npm run no-such-script" } },
			]),
			`Bug ${at + 1} is fixed. The price now follows the count at once, also with a slow connection, and the test for it fails without the change.`,
		]).flat(),
	],
} as const satisfies Readonly<Record<string, readonly [string, readonly string[]]>>;
const models = {
	drawn: await scripted("Draws", SAID.drawn[1]),
	fails: await scripted("Fails", SAID.fails[1]),
	many: await scripted("Many", SAID.many[1]),
};
const made = await server.host.root(async (ctx) => {
	const things = await ctx.get(Things, {});
	const by = { kind: "person", person: page.as.person } as const;
	const project = async (name: string) =>
		(await makeWorkspace(things, Project, { workspace: pi, name, input: { folder: FOLDER, model }, by }, ctx))
			.workspace;
	const session = async (workspace: WorkspaceId, name: string, own: typeof busy | undefined = undefined) =>
		(
			await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace, name, input: own === undefined ? {} : { model: own }, by },
				ctx,
			)
		).workspace;
	const [infra, docs, storefront] = [await project("infra"), await project("handbook"), await project("storefront")];
	const { workspace: tutor } = await makeWorkspace(
		things,
		TutorSpace,
		{ workspace: pi, name: "Tutor", input: {}, by },
		ctx,
	);
	await session(tutor, "Bring the note up to date");
	const lesson = await session(tutor, "System Programming");
	const loose = await session(pi, "Compare standing desks", maker);
	const loose2 = await session(pi, "Can I use pi roam on multiple machines and for both personal and professional");
	const region = await session(infra, "Roll out the new region", busy);
	await session(infra, "Rotate the staging certificates");
	const old = await session(docs, "Rewrite the onboarding page");
	const checkout = await session(storefront, "Add Apple Pay to checkout", slow);
	const link = await session(
		storefront,
		"https://x.com/lh________hl/status/2135557977239089447 sounds like a good plugin",
		suggests,
	);
	const [cleanup, webhook, region2] = [
		await session(storefront, "Clean up finished pieces", asksFirst),
		await session(storefront, "Set up the payment webhook", asksNext),
		await session(infra, "Plan the second cluster", wonders),
	];
	const drawn = await session(storefront, "Compare what we could use", models.drawn);
	const fails = await session(storefront, "Receipts by the new mail server", models.fails);
	const many = await session(storefront, "Open bugs of the shop", models.many);
	const chat = await session(storefront, "Cart drawer flickers in Safari");
	await makeThing(things, BoardKind, { workspace: storefront, name: "Checkout flow", input: {}, by }, ctx);
	const { thing: notes } = await makeThing(
		things,
		DocumentKind,
		{ workspace: storefront, name: "Launch notes", input: { markdown: `# Launch notes\n\n${ANSWER}` }, by },
		ctx,
	);
	return {
		drawn,
		fails,
		many,
		cleanup,
		webhook,
		region2,
		loose2,
		old,
		link,
		lesson,
		infra,
		docs,
		storefront,
		loose,
		region,
		checkout,
		chat,
		notes,
		pi,
	};
}, context);
// Stopped by its id it takes its browser, its server and its folder along: a browser left standing keeps its memory.
for (const signal of ["SIGTERM", "SIGINT"] as const)
	process.once(signal, async () => {
		await page.close(context).catch(() => undefined);
		await rm(join(FOLDER, ".."), { recursive: true, force: true });
		process.exit(0);
	});
await Promise.all(
	(["drawn", "fails", "many"] as const).map(async (name) => {
		const [first, answers] = SAID[name];
		const times = name === "many" ? answers.length / 2 : answers.length;
		for (let at = 0; at < times; at++) {
			const text = at === 0 ? first : "Go on";
			const author = { kind: "person", person: page.as.person, name: "You" } as const;
			await server.host.root(
				async (ctx) =>
					(await ctx.get(SessionControl, { session: sessionOf(made[name]) })).send(
						{ text, author, requestId: `${name}-${at}`, whenBusy: "followUp" },
						ctx,
					),
				context,
			);
			const state = () =>
				server.host.root(
					async (ctx) =>
						(await (await ctx.get(SessionControl, { session: sessionOf(made[name]) })).answer({}, ctx)).state,
					context,
				);
			while ((await state()) === "working") await new Promise((next) => setTimeout(next, 40));
		}
	}),
);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const orders: Record<string, (arg: string) => Promise<unknown>> = {
	open: async (path) => {
		await page.open(path);
		await wait(1200);
	},
	eval: (code) => browser.evaluate(code),
	click: (selector) => browser.click(selector),
	type: async (arg) => {
		const [selector, text] = JSON.parse(arg) as [string, string];
		await browser.click(selector);
		await browser.type(selector, text);
	},
	enter: () => browser.enter(),
	escape: () => browser.escape(),
	hover: async (arg) => {
		const box = await browser.box(arg);
		await browser.call("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x: box.x + box.width / 2,
			y: box.y + box.height / 2,
		});
	},
	size: (name) => {
		if (name === "phone") return browser.size(PHONE);
		if (name === "desktop") return browser.size({ width: 1440, height: 900, phone: false });
		if (name === "small") return browser.size(DESKTOP);
		const [width, height] = name.split("x").map(Number) as [number, number];
		return browser.size({ width, height, phone: width < 500 });
	},
	scheme: (scheme) => browser.colorScheme(scheme as "light" | "dark"),
	shot: async (path) => {
		await wait(350);
		await browser.screenshot(path);
	},
	// `[code, frames, path]`: runs the code and keeps what the page shows from then on.
	film: async (arg) => {
		const [code, frames, path] = JSON.parse(arg) as [string, number, string];
		await browser.call("Animation.enable");
		await browser.call("Animation.setPlaybackRate", { playbackRate: 0.12 });
		const start = Date.now();
		const times: number[] = [];
		await browser.evaluate(code);
		for (let at = 0; at < frames; at++) {
			await browser.screenshot(`${path}-${at}.png`);
			times.push(Date.now() - start);
		}
		await browser.call("Animation.setPlaybackRate", { playbackRate: 1 });
		return times;
	},
	key: async (arg) => {
		const { key, code, modifiers } = JSON.parse(arg) as { key: string; code: string; modifiers: number };
		const press = { key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) };
		await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...press });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...press });
	},
	cdp: async (arg) => {
		const [method, params] = JSON.parse(arg) as [string, object];
		return await browser.call(method, params);
	},
	errors: async () => browser.errors,
	apply: async () => await (server as unknown as { apply?: () => Promise<unknown> }).apply?.(),
	made: async () => ({ ...made, app: CodingApp, origin: page.origin }),
};
createServer((request, response) => {
	let body = "";
	request.on("data", (part) => {
		body += part;
	});
	request.on("end", async () => {
		const name = (request.url ?? "/").slice(1);
		try {
			const answer = await orders[name]?.(body);
			response.end(typeof answer === "string" ? answer : JSON.stringify(answer ?? "ok"));
		} catch (error) {
			response.statusCode = 500;
			response.end(String(error));
		}
	});
}).listen(PORT, "127.0.0.1", () => console.log("rig ready", JSON.stringify(made)));
